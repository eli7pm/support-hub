import { createRoot } from "react-dom/client";
import { HubPage, hubApi } from "@support-hub/hub/page";
import { DemoBar } from "../DemoBar.tsx";

createRoot(document.getElementById("root")!).render(<><DemoBar /><HubPage api={hubApi()} /></>);
