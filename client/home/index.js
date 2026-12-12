
const byId = id => document.getElementById(id);
// @connection-status
byId('retry').onclick = check;
// @share
// @storage
storage();
check();
