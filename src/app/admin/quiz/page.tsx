import { redirect } from "next/navigation";

// The read-only question list moved into Quiz Management.
export default function OldQuizBank() {
  redirect("/admin/quizzes");
}
