(() => {
  const account = document.querySelector(".desk-account");
  if (!account) return;

  function closeOutside(event) {
    if (account.open && !account.contains(event.target)) account.open = false;
  }

  document.addEventListener("click", closeOutside);
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && account.open) {
      account.open = false;
      account.querySelector("summary").focus();
    }
  });
})();
