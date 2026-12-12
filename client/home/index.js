
const byId = id => document.getElementById(id);
// @connection-status
byId('retry').onclick = check;
// @share
// @storage
storage();
check();

const tabs = document.querySelectorAll('[data-view]');
function selectView(view) {
  for (const tab of tabs) {
    const active = tab.dataset.view === view;
    tab.setAttribute('aria-pressed', String(active));
    byId(tab.dataset.view).hidden = !active;
  }
}
for (const tab of tabs) tab.onclick = () => selectView(tab.dataset.view);
selectView('play');
