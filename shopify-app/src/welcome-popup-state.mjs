export function createPopupSessionState() {
  let dismissedForPage = false;

  return {
    canOpen(persistentlySuppressed = false) {
      return !dismissedForPage && !persistentlySuppressed;
    },
    dismiss() {
      dismissedForPage = true;
    },
    // Soft-dismiss path: hide the modal but let the sidebar teaser reopen it.
    allowReopen() {
      dismissedForPage = false;
    },
  };
}
