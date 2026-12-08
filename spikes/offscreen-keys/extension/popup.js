const out = document.getElementById('out');
const show = (v) => { out.textContent = JSON.stringify(v); };
document.getElementById('unlock').onclick = async () => {
  show(await chrome.runtime.sendMessage({ type: 'unlock', passphrase: document.getElementById('pass').value }));
};
document.getElementById('lock').onclick = async () => show(await chrome.runtime.sendMessage({ type: 'lock' }));
