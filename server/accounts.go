package main

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/mail"
	"os"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

type account struct {
	ID    int64  `json:"id"`
	Email string `json:"email"`
}

const sessionLifetime = 7 * 24 * time.Hour

func secureCookies() bool {
	return os.Getenv("RENDER") == "true" || os.Getenv("COOKIE_SECURE") != "false"
}
func cookieName() string {
	if secureCookies() {
		return "__Host-night_arcade"
	}
	return "night_arcade_local"
}

func fail(w http.ResponseWriter, status int, message string) {
	respond(w, status, map[string]string{"error": message})
}
func readJSON(w http.ResponseWriter, r *http.Request, target any) bool {
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if media != "application/json" {
		fail(w, 415, "Use application/json.")
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10))
	d.DisallowUnknownFields()
	if d.Decode(target) != nil || d.Decode(new(any)) != io.EOF {
		fail(w, 400, "Invalid request body.")
		return false
	}
	return true
}
func tokenDigest(token string) []byte {
	digest := sha256.Sum256([]byte(token))
	return digest[:]
}

func currentAccount(db *sql.DB, r *http.Request) (account, error) {
	var a account
	c, err := r.Cookie(cookieName())
	if err != nil || len(c.Value) != 64 {
		return a, sql.ErrNoRows
	}
	err = db.QueryRowContext(r.Context(), `SELECT a.id,a.email FROM sessions s JOIN accounts a ON a.id=s.account_id
 WHERE s.token_hash=$1 AND s.expires_at>now()`, tokenDigest(c.Value)).Scan(&a.ID, &a.Email)
	return a, err
}

func signedIn(db *sql.DB, next func(http.ResponseWriter, *http.Request, account)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		a, err := currentAccount(db, r)
		if errors.Is(err, sql.ErrNoRows) {
			fail(w, 401, "Sign in to continue.")
			return
		}
		if err != nil {
			fail(w, 503, "Account service unavailable.")
			return
		}
		next(w, r, a)
	}
}

func setSession(w http.ResponseWriter, token string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: cookieName(), Value: token, Path: "/", HttpOnly: true, Secure: secureCookies(), SameSite: http.SameSiteLaxMode, MaxAge: maxAge})
}

// Bound simultaneous CPU-intensive password operations on the free instance.
var passwordSlots = make(chan struct{}, 2)

// For this single-instance demo, keep a bounded ten-minute window per email.
// Apply the same limit to unknown emails. Entries disappear when the window ends.
var loginWindows = struct {
	sync.Mutex
	failures map[string]int
}{failures: make(map[string]int)}

func loginAllowed(email string) bool {
	loginWindows.Lock()
	defer loginWindows.Unlock()
	return loginWindows.failures[email] < 10 && (len(loginWindows.failures) < 4096 || loginWindows.failures[email] > 0)
}

func failedLogin(email string) {
	loginWindows.Lock()
	defer loginWindows.Unlock()
	if loginWindows.failures[email] == 0 {
		time.AfterFunc(10*time.Minute, func() {
			loginWindows.Lock()
			delete(loginWindows.failures, email)
			loginWindows.Unlock()
		})
	}
	loginWindows.failures[email]++
}

func credentials(db *sql.DB, register bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			Email    string `json:"email"`
			Password string `json:"password"`
		}
		if !readJSON(w, r, &input) {
			return
		}
		email := strings.ToLower(strings.TrimSpace(input.Email))
		addr, err := mail.ParseAddress(email)
		if err != nil || addr.Address != email || len(email) > 254 || len(input.Password) > 72 || len(input.Password) < 10 {
			fail(w, 400, "Use a valid email address and a password of 10–72 bytes.")
			return
		}
		if !register && !loginAllowed(email) {
			w.Header().Set("Retry-After", "600")
			fail(w, 429, "Too many sign-in attempts. Try again in ten minutes.")
			return
		}
		select {
		case passwordSlots <- struct{}{}:
			defer func() { <-passwordSlots }()
		default:
			fail(w, 429, "Too many sign-in requests. Try again shortly.")
			return
		}
		var a account
		a.Email = email
		var hash []byte
		if register {
			hash, err = bcrypt.GenerateFromPassword([]byte(input.Password), 12)
		} else {
			err = db.QueryRowContext(r.Context(), "SELECT id,password_hash FROM accounts WHERE email=$1", email).Scan(&a.ID, &hash)
			if errors.Is(err, sql.ErrNoRows) {
				// Match the hashing cost of a failed password for a known account.
				hash = []byte("$2a$12$EXRkfkdmXn2gzds2SSituuGdnqfSeN4MQUw1Kwc8T6I4OAC9tXMWC")
				err = nil
			}
			if err == nil && (bcrypt.CompareHashAndPassword(hash, []byte(input.Password)) != nil || a.ID == 0) {
				failedLogin(email)
				fail(w, 401, "Incorrect email or password.")
				return
			}
		}
		if err != nil {
			fail(w, 503, "Account service unavailable.")
			return
		}
		tx, err := db.BeginTx(r.Context(), nil)
		if err != nil {
			fail(w, 503, "Account service unavailable.")
			return
		}
		defer tx.Rollback()
		if register {
			err = tx.QueryRowContext(r.Context(), "INSERT INTO accounts(email,password_hash) VALUES ($1,$2) ON CONFLICT(email) DO NOTHING RETURNING id", email, string(hash)).Scan(&a.ID)
			if errors.Is(err, sql.ErrNoRows) {
				fail(w, 409, "An account with that email already exists.")
				return
			}
		}
		token := make([]byte, 32)
		rand.Read(token)
		value := hex.EncodeToString(token)
		if err == nil {
			var previous []byte
			if old, e := r.Cookie(cookieName()); e == nil {
				previous = tokenDigest(old.Value)
			}
			_, err = tx.ExecContext(r.Context(), "DELETE FROM sessions WHERE token_hash=$1 OR expires_at<=now()", previous)
		}
		if err == nil {
			_, err = tx.ExecContext(r.Context(), "INSERT INTO sessions(token_hash,account_id,expires_at) VALUES($1,$2,$3)", tokenDigest(value), a.ID, time.Now().Add(sessionLifetime))
		}
		if err != nil || tx.Commit() != nil {
			fail(w, 503, "Could not start your session.")
			return
		}
		setSession(w, value, int(sessionLifetime.Seconds()))
		if register {
			respond(w, 201, a)
		} else {
			respond(w, 200, a)
		}
	}
}

func logout(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input struct{}
		if !readJSON(w, r, &input) {
			return
		}
		if c, err := r.Cookie(cookieName()); err == nil {
			if _, err = db.ExecContext(r.Context(), "DELETE FROM sessions WHERE token_hash=$1", tokenDigest(c.Value)); err != nil {
				fail(w, 503, "Could not sign out. Try again.")
				return
			}
		}
		setSession(w, "", -1)
		w.WriteHeader(http.StatusNoContent)
	}
}
