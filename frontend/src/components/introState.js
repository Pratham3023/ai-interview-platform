// Whether the opening titles should play: once per browser session.
export const shouldPlayIntro = () => {
  try { return !sessionStorage.getItem('intro-seen') } catch { return false }
}
