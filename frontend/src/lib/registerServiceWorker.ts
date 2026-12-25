/** 오프라인에서도 앱이 열리게 한다. 개발 서버에서는 켜지 않는다. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
      // 등록에 실패해도 앱은 온라인에서 그대로 동작한다.
    })
  })
}
