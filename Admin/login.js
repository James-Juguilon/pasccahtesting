const form = document.getElementById('login-form');
const errorMessage = document.getElementById('login-error');
const loginButton = document.getElementById('login-button');

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
}

// Already signed in? Go straight to the dashboard.
fetch('/api/session', { cache: 'no-store', credentials: 'same-origin' })
  .then((response) => response.json())
  .then((result) => {
    if (result.authenticated === true) window.location.replace('/Admin/');
  })
  .catch(() => {});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorMessage.hidden = true;
  loginButton.disabled = true;
  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: form.elements.username.value,
        password: form.elements.password.value,
      }),
    });
    let result = {};
    try {
      result = await response.json();
    } catch {
      // Non-JSON response; fall through to the generic message below.
    }
    if (!response.ok) {
      throw new Error(result.error || `Login failed (${response.status}).`);
    }
    window.location.replace('/Admin/');
  } catch (error) {
    showError(error instanceof Error ? error.message : 'Unable to log in.');
    form.elements.password.value = '';
    loginButton.disabled = false;
  }
});
