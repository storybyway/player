package router

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"anime-agent/api/internal/testsupport"
	sqltest "anime-agent/api/internal/testsupport/fixtures"
	"go.uber.org/zap"
	"golang.org/x/crypto/bcrypt"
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
