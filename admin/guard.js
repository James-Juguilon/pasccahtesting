// Hides the dashboard until the server confirms an admin session, otherwise sends the visitor to the login page.
// This only controls what the page shows; every write to the archive is re-checked by the API.
(() => {
  const root = document.documentElement;
  root.style.visibility = 'hidden';
  fetch('/api/session', { cache: 'no-store', credentials: 'same-origin' })
    .then((response) => response.json())
    .then((result) => {
      if (result.authenticated === true) {
        root.style.visibility = '';
      } else {
        window.location.replace('/admin/login.html');
      }
    })
    .catch(() => {
      window.location.replace('/admin/login.html');
    });
})();
