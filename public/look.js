// The chosen look: light, dark, or whatever the computer uses. It holds nothing private.
// A plain script in the head runs before anything is drawn, so a page never flashes first.
{
  const apply = () => {
    const look = localStorage.getItem("look");
    if (look === "light" || look === "dark") document.documentElement.dataset.look = look;
    else delete document.documentElement.dataset.look;
  };
  apply();
  // Another page of 2FA Chest changed it.
  addEventListener("storage", apply);
}
