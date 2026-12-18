package main

import (
	"net/http/httptest"
	"testing"
)

func TestLoginWindowIsPerEmail(t *testing.T) {
	const email = "limited@example.invalid"
	for range 10 {
		if !loginAllowed(email) {
			t.Fatal("limited before ten failures")
		}
		failedLogin(email)
	}
	if loginAllowed(email) || !loginAllowed("another@example.invalid") {
		t.Fatal("expected only the first email to be limited")
	}
	t.Cleanup(func() {
		loginWindows.Lock()
		delete(loginWindows.failures, email)
		loginWindows.Unlock()
	})
}

func TestHostedSessionCookie(t *testing.T) {
	t.Setenv("RENDER", "true")
	t.Setenv("COOKIE_SECURE", "false")
	w := httptest.NewRecorder()
	setSession(w, "test-value", int(sessionLifetime.Seconds()))
	c := w.Result().Cookies()[0]
	if c.Name != "__Host-night_arcade" || !c.Secure || !c.HttpOnly || c.Path != "/" || c.Domain != "" {
		t.Fatal("hosted session cookie must remain secure even with local HTTP settings")
	}
}
