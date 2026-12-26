import { createRoot } from "react-dom/client";
import { HubPage, hubApi } from "./HubPage.tsx";

createRoot(document.getElementById("root")!).render(<HubPage api={hubApi()} />);
