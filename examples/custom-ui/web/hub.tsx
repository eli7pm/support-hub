import { createRoot } from "react-dom/client";
import { HubPage, hubApi } from "@support-hub/hub/page";
import { CustomUi } from "./kit.tsx";

createRoot(document.getElementById("root")!).render(<CustomUi><HubPage api={hubApi()} /></CustomUi>);
