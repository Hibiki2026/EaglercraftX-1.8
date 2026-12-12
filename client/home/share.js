byId('share').onclick = async () => {
  const url = location.origin + '/';
  try {
    await navigator.clipboard.writeText(url);
    byId('share').textContent = 'URLをコピーしました';
  } catch {
    const link = byId('link');
    link.hidden = false;
    link.value = url;
    link.select();
  }
};
