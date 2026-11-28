document.getElementById('logout-button')?.addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const response = await fetch('/admin/logout.php', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Logout failed (${response.status}).`);
    window.location.replace('/admin/login.php');
  } catch (error) {
    button.disabled = false;
    const feedback = document.getElementById('feedback');
    feedback.textContent = error instanceof Error ? error.message : 'Unable to log out.';
    feedback.classList.add('error');
  }
});
