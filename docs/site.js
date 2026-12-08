// Optional, future publication only. Leave empty in the local edition.
// Do not derive a public URL from location.href: a preview or file URL is not a competition link.
(() => {
  const publicSiteUrl = '';
  if (!publicSiteUrl) return;
  const slot = document.getElementById('public-url');
  if (!slot) return;
  try {
    const url = new URL(publicSiteUrl);
    if (url.protocol !== 'https:' || url.username || url.password) return;
    const link = document.createElement('a');
    link.href = url.href;
    link.textContent = url.href;
    slot.replaceChildren(link);
  } catch { /* Leave an unset link non-interactive. */ }
})();
