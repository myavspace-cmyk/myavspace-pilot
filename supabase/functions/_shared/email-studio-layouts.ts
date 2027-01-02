import { newEmailBlock, type EmailBlock } from "./email-design.ts";
const b = (type: EmailBlock["type"], id: string, title = "", text = ""): EmailBlock => ({ ...newEmailBlock(type,id), title, text });
export const STUDIO_LAYOUTS: Record<string, { label: string; blocks: EmailBlock[] }> = {
  minimal: { label: "Minimal", blocks: [b("message","message"), b("action","action")] },
  corporate: { label: "Corporate", blocks: [b("message","message"), b("divider","divider"), b("action","action")] },
  newsletter: { label: "Newsletter", blocks: [b("heading","heading","News and updates"), b("message","message"), b("divider","divider"), b("action","action")] },
  modern: { label: "Modern", blocks: [b("message","message"), b("card","card","Next steps","Add a short note here."), b("action","action")] },
  classic: { label: "Classic", blocks: [b("message","message"), b("action","action"), b("divider","divider")] },
};
