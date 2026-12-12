import { createElement } from "react";
// The real AdSlot asks the database whether this viewer sees ads; page tests only check where the slot sits.
export default function AdSlot({ placement }) { return createElement("div", { "data-ad-slot": placement }); }
