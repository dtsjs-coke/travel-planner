/** 지금 고칠 수 없는 까닭(명세 9.3). */
export function lockReason(online: boolean, canEdit: boolean, viewer = false): string {
  if (viewer) return '보기만 할 수 있어요.'
  if (!online) return '인터넷이 끊겨서 지금은 고칠 수 없어요. 연결되면 다시 눌러 주세요.'
  if (canEdit) return '새 내용을 불러오는 중이에요. 잠시 뒤에 다시 눌러 주세요.'
  return '서버가 깨어나는 중이라 아직 고칠 수 없어요. 1분쯤 뒤에 다시 눌러 주세요.'
}
