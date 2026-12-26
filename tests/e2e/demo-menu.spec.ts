import { expect, test } from "@playwright/test";

for (const [look, baseURL] of [["shadcn", "http://localhost:4417"], ["Radix Themes", "http://localhost:4419"]]) {
  test(`every demo page has the menu (${look})`, async ({ page }) => {
    const menu = page.getByRole("navigation", { name: "Demo pages" });
    for (const [name, path] of [["Ticket", "/demo"], ["Gmail", "/demo/gmail"], ["Hub page", "/"]] as const) {
      await page.goto(baseURL + path);
      await expect(menu.getByRole("link")).toHaveText(["Ticket", "Gmail", "Hub page"]);
      await expect(menu.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
    }
    await page.getByRole("link", { name: "Sign in with Google" }).click();
    await menu.getByRole("link", { name: "Ticket" }).click();
    await expect(page.frameLocator("iframe").getByRole("heading", { name: "Triage" })).toBeVisible();
  });
}
