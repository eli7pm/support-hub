import { createRoot } from "react-dom/client";
import { Sidebar } from "@support-hub/zendesk/page";
import { CustomUi } from "./kit.tsx";

createRoot(document.getElementById("root")!).render(<CustomUi><Sidebar /></CustomUi>);
