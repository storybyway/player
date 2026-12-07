package router

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"anime-agent/api/internal/testsupport"
	sqltest "anime-agent/api/internal/testsupport/fixtures"
	"github.com/decred/dcrd/dcrec/secp256k1/v4"
	"github.com/decred/dcrd/dcrec/secp256k1/v4/ecdsa"
	"go.uber.org/zap"
	"golang.org/x/crypto/bcrypt"
	"golang.org/x/crypto/sha3"
)

func TestGlobalReaderDisablesDomesticEndpoints(t *testing.T) {
	t.Setenv("FOLIO_GLOBAL_READER", "true")
	api := New(nil, zap.NewNop())
	for _, path := range []string{
		"/api/v1/reader/code",
		"/api/v1/reader/wechat/start",
		"/api/v1/reader/native/store/notifications",
		"/api/billing/alipay/notify",
	} {
		res := httptest.NewRecorder()
		api.ServeHTTP(res, httptest.NewRequest(http.MethodPost, path, nil))
		if res.Code != http.StatusNotFound {
			t.Fatalf("%s returned %d", path, res.Code)
		}
	}
}

func TestGlobalReaderEmailCodeAndSession(t *testing.T) {
	t.Setenv("FOLIO_GLOBAL_READER", "true")
	db := testsupport.Database(t)
	api := New(db, zap.NewNop())
	hash, err := bcrypt.GenerateFromPassword([]byte("123456"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(context.Background(), sqltest.SeedEmailCode, hash, "0 sec", 0); err != nil {
		t.Fatal(err)
	}

	call := func(method, path, payload, token, id string, want int) map[string]string {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/global-reader/"+path, strings.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("X-Reader-ID", id)
		res := httptest.NewRecorder()
		api.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("%s returned %d, want %d", path, res.Code, want)
		}
		if want != http.StatusOK {
			return nil
		}
		var body map[string]string
		if err := json.Unmarshal(res.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return body
	}

	const payload = `{"email":"Test@example.org","code":"123456"}`
	token := call(http.MethodPost, "verify", payload, "", "", 200)["token"]
	if token == "" {
		t.Fatal("missing reader session token")
	}
	call(http.MethodPost, "verify", payload, "", "", 400)
	id := call(http.MethodGet, "session", "", token, "", 200)["id"]
	if id == "" {
		t.Fatal("missing reader identity")
	}
	call(http.MethodPost, "logout", "", token, "wrong-reader", 409)
	call(http.MethodPost, "logout", "", token, id, 204)
	call(http.MethodGet, "session", "", token, "", 401)
}

func TestGlobalWalletChallengeAndReader(t *testing.T) {
	t.Setenv("FOLIO_GLOBAL_READER", "true")
	t.Setenv("SITE_URL", "https://global.example.test")
	t.Setenv("WALLET_CHAIN_ID", "84532")
	db := testsupport.Database(t)
	api := New(db, zap.NewNop())

	key, err := secp256k1.GeneratePrivateKey()
	if err != nil {
		t.Fatal(err)
	}
	hash := sha3.NewLegacyKeccak256()
	_, _ = hash.Write(key.PubKey().SerializeUncompressed()[1:])
	address := "0x" + hex.EncodeToString(hash.Sum(nil)[12:])
	sign := func(message string) string {
		hash.Reset()
		_, _ = fmt.Fprintf(hash, "\x19Ethereum Signed Message:\n%d%s", len(message), message)
		compact := ecdsa.SignCompact(key, hash.Sum(nil), false)
		return "0x" + hex.EncodeToString(append(compact[1:], compact[0]))
	}
	call := func(method, path, payload, token string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/api/v1/global-reader/"+path, strings.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		res := httptest.NewRecorder()
		api.ServeHTTP(res, req)
		return res
	}
	read := func(res *httptest.ResponseRecorder, want int) map[string]string {
		t.Helper()
		if res.Code != want {
			t.Fatalf("wallet response %d, want %d: %s", res.Code, want, res.Body)
		}
		var out map[string]string
		if err := json.Unmarshal(res.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	challenge := func(chain int) *httptest.ResponseRecorder {
		return call("POST", "wallet/challenge", fmt.Sprintf(`{"address":%q,"chainId":%d}`, address, chain), "")
	}
	verify := func(nonce, signature string) *httptest.ResponseRecorder {
		return call("POST", "wallet/verify", fmt.Sprintf(`{"nonce":%q,"signature":%q}`, nonce, signature), "")
	}

	read(challenge(1), 400)
	first := read(challenge(84532), 201)
	if !strings.HasPrefix(first["message"], "global.example.test wants you to sign in") ||
		!strings.Contains(first["message"], "\nChain ID: 84532\n") {
		t.Fatalf("unexpected challenge: %s", first["message"])
	}
	read(verify(first["nonce"], sign(strings.ReplaceAll(first["message"], "global.example.test", "other.example.test"))), 400)
	read(verify(first["nonce"], sign(strings.ReplaceAll(first["message"], "84532", "1"))), 400)

	sig := sign(first["message"])
	var results [2]*httptest.ResponseRecorder
	var wg sync.WaitGroup
	for i := range results {
		wg.Go(func() { results[i] = verify(first["nonce"], sig) })
	}
	wg.Wait()
	if results[0].Code == 400 {
		results[0], results[1] = results[1], results[0]
	}
	token := read(results[0], 200)["token"]
	read(results[1], 400)
	owner := read(call("GET", "session", "", token), 200)["id"]
	if owner == "" {
		t.Fatal("wallet sign-in did not establish a reader")
	}

	second := read(challenge(84532), 201)
	token = read(verify(second["nonce"], sign(second["message"])), 200)["token"]
	if read(call("GET", "session", "", token), 200)["id"] != owner {
		t.Fatal("same wallet acquired another Reader UUID")
	}

	expired := read(challenge(84532), 201)
	_, err = db.Exec(context.Background(),
		"UPDATE reader_wallet_challenges SET issued_at=now()-interval '6 minutes',expires_at=now()-interval '1 minute' WHERE nonce=$1",
		expired["nonce"])
	if err != nil {
		t.Fatal(err)
	}
	read(verify(expired["nonce"], sign(expired["message"])), 400)
}
