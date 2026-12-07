package reader

import (
	"errors"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"

	queries "anime-agent/api/internal/repository/queries/reader"
	walletIdentity "anime-agent/api/internal/service/reader"
)

var walletNonce = regexp.MustCompile(`^[a-f0-9]{64}$`)
var errWalletChallenge = errors.New("invalid wallet challenge")

type walletConfig struct {
	origin *url.URL
	chain  int64
}

func walletConfiguration() (walletConfig, bool) {
	chain, err := strconv.ParseInt(os.Getenv("WALLET_CHAIN_ID"), 10, 64)
	if err != nil || chain != walletIdentity.BaseSepolia {
		return walletConfig{}, false
	}
	origin, err := url.Parse(os.Getenv("SITE_URL"))
	if err != nil || origin.Scheme != "https" || origin.Hostname() == "" || origin.User != nil ||
		(origin.Path != "" && origin.Path != "/") || origin.RawQuery != "" || origin.Fragment != "" || origin.ForceQuery {
		return walletConfig{}, false
	}
	origin.Host = strings.ToLower(origin.Host)
	origin.Path, origin.RawPath = "", ""
	return walletConfig{origin: origin, chain: chain}, true
}

func (s service) issueWallet(cfg walletConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in struct {
			Address string
			ChainID int64
		}
		if c.ShouldBindJSON(&in) != nil || in.ChainID != cfg.chain {
			fail(c, http.StatusBadRequest, "Invalid wallet or chain.")
			return
		}
		address := walletIdentity.NormalizeWalletAddress(in.Address)
		if address == "" {
			fail(c, http.StatusBadRequest, "Invalid wallet address.")
			return
		}
		nonce, err := randomToken()
		if err != nil {
			fail(c, http.StatusServiceUnavailable, "Wallet sign-in unavailable.")
			return
		}
		issuedAt := time.Now().UTC().Truncate(time.Second)
		expiresAt := issuedAt.Add(5 * time.Minute)
		ctx := c.Request.Context()
		err = pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, queries.LockWalletIssuer); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, queries.PurgeWalletChallenges); err != nil {
				return err
			}
			inserted, err := tx.Exec(ctx, queries.IssueWalletChallenge, nonce, address, cfg.origin.String(), cfg.chain, issuedAt, expiresAt)
			if err == nil && inserted.RowsAffected() != 1 {
				return errWalletChallenge
			}
			return err
		})
		if errors.Is(err, errWalletChallenge) {
			c.Header("Retry-After", "60")
			fail(c, http.StatusTooManyRequests, "Wait before requesting another signature.")
			return
		}
		if err != nil {
			fail(c, http.StatusServiceUnavailable, "Wallet sign-in unavailable.")
			return
		}
		c.JSON(http.StatusCreated, gin.H{"nonce": nonce, "message": walletIdentity.SIWEMessage(cfg.origin, address, nonce, cfg.chain, issuedAt, expiresAt)})
	}
}

func (s service) verifyWallet(cfg walletConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in struct {
			Nonce     string
			Signature string
		}
		if c.ShouldBindJSON(&in) != nil || !walletNonce.MatchString(in.Nonce) {
			fail(c, http.StatusBadRequest, "Invalid wallet signature.")
			return
		}
		ctx := c.Request.Context()
		var token string
		err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
			var address, origin string
			var chain int64
			var issued, expires time.Time
			err := tx.QueryRow(ctx, queries.WalletChallenge, in.Nonce).Scan(&address, &origin, &chain, &issued, &expires)
			if errors.Is(err, pgx.ErrNoRows) {
				return errWalletChallenge
			}
			if err != nil {
				return err
			}
			if origin != cfg.origin.String() || chain != cfg.chain ||
				!walletIdentity.VerifySIWE(walletIdentity.SIWEMessage(cfg.origin, address, in.Nonce, chain, issued, expires), address, in.Signature) {
				return errWalletChallenge
			}
			consumed, err := tx.Exec(ctx, queries.ConsumeWalletChallenge, in.Nonce)
			if err != nil {
				return err
			}
			if consumed.RowsAffected() != 1 {
				return errWalletChallenge
			}
			if _, err = tx.Exec(ctx, queries.LockWalletIdentity, address); err != nil {
				return err
			}
			var reader string
			err = tx.QueryRow(ctx, queries.FindWalletReader, address).Scan(&reader)
			if errors.Is(err, pgx.ErrNoRows) {
				if err = tx.QueryRow(ctx, queries.CreateWalletReader).Scan(&reader); err != nil {
					return err
				}
				_, err = tx.Exec(ctx, queries.BindWalletReader, address, reader)
			}
			if err != nil {
				return err
			}
			token, err = newSession(ctx, tx, reader)
			return err
		})
		if errors.Is(err, errWalletChallenge) {
			fail(c, http.StatusBadRequest, "Invalid or expired wallet signature.")
			return
		}
		if err != nil {
			fail(c, http.StatusServiceUnavailable, "Wallet sign-in unavailable.")
			return
		}
		c.JSON(http.StatusOK, gin.H{"token": token})
	}
}
