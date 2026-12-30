const copy = document.getElementById("copy");
const commands = document.getElementById("commands");
copy.hidden = false;
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(commands.textContent);
    copy.textContent = "Copied";
  } catch {
    getSelection().selectAllChildren(commands);
    copy.textContent = "Commands selected";
  }
};
