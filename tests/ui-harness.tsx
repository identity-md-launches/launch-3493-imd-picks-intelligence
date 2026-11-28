import { createRoot } from "react-dom/client";
import { act } from "react";
import { App } from "../src/App.tsx";
export { act };
export function mount(el: HTMLElement) { const r = createRoot(el); act(() => r.render(<App />)); return r; }
