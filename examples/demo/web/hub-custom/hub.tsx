import { createRoot } from "react-dom/client";
import { CustomUi } from "@support-hub/custom-ui-example/kit";
import { HubPage, hubApi } from "@support-hub/hub/page";
import { DemoBar } from "../DemoBar.tsx";

createRoot(document.getElementById("root")!).render(<CustomUi><DemoBar /><HubPage api={hubApi()} /></CustomUi>);
