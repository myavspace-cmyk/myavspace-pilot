/** Task title for a labor and gear check: "Check: <text>", control characters removed, at most 200 characters (save_task's limit). */
export const checkTaskTitle = (text: string) => `Check: ${text.replace(/[\u0000-\u001f\u007f]/g, " ").trim()}`.slice(0, 200);
