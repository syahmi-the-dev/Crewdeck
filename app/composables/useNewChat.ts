/** Open the navbar's New chat dialog with a folder filled in: `useNewChat().value = path` (NewChatButton.vue picks it up). */
export const useNewChat = () => useState<string | null>('new-chat-cwd', () => null)
