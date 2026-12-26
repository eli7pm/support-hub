import { expect, test } from "@playwright/test";

test("turn an email into a ticket, add a note and reply with a macro", async ({ page }) => {
  await page.goto("/demo/gmail");
  const sidebar = page.getByRole("complementary", { name: "Support Hub" });
  await sidebar.getByRole("button", { name: "Create ticket" }).click();
  await expect(sidebar.getByRole("heading", { name: /Invoice shows the wrong address/ })).toBeVisible();
  await sidebar.getByLabel("priority").selectOption("high");
  await sidebar.getByLabel("New internal note").fill("Checked the billing page");
  await sidebar.getByRole("button", { name: "Add note" }).click();
  await expect(sidebar.getByText("Checked the billing page")).toBeVisible();
  const notes = sidebar.locator("[data-slot=card]").filter({ has: page.getByRole("button", { name: "Internal notes" }) });
  await notes.getByRole("button", { name: "Mention someone" }).click();
  await notes.getByRole("button", { name: "@Lena Ortiz" }).click();
  await sidebar.getByLabel("New internal note").pressSequentially("please check :eyes");
  await notes.getByRole("button", { name: ":eyes:", exact: false }).first().click();
  await notes.getByRole("button", { name: "Add note" }).click();
  await expect(notes.getByRole("listitem").filter({ hasText: "@Lena Ortiz please check 👀" })).toBeVisible();
  const long = "Checked the invoice settings. ".repeat(20);
  await sidebar.getByLabel("New internal note").fill(long);
  await notes.getByRole("button", { name: "Add note" }).click();
  await notes.getByRole("button", { name: "Show more" }).click();
  await notes.getByRole("button", { name: "Show less" }).click();
  await sidebar.getByLabel("New internal note").fill("Unfinished");
  await notes.getByRole("button", { name: "Internal notes" }).click();
  await expect(sidebar.getByLabel("New internal note")).toBeHidden();
  await notes.getByRole("button", { name: "Internal notes" }).click();
  await expect(sidebar.getByLabel("New internal note")).toHaveValue("Unfinished");
  // Borders vanish in a shadow root unless Tailwind's properties are registered on the page.
  await expect(sidebar.getByLabel("New internal note")).toHaveCSS("border-top-style", "solid");
  await page.getByRole("button", { name: "Macros" }).click();
  await page.getByRole("button", { name: "Ask for a sample file" }).click();
  await expect(page.getByLabel("Reply", { exact: true })).toHaveValue(/send us a file/);
  await page.reload();
  await expect(sidebar.getByLabel("priority")).toHaveValue("high");
});

test("long links and words stay inside the sidebar", async ({ page }) => {
  await page.goto("/demo/gmail");
  const sidebar = page.getByRole("complementary", { name: "Support Hub" });
  const note = sidebar.getByLabel("New internal note");
  await sidebar.getByRole("button", { name: "Create ticket" }).or(note).first().waitFor();
  if (!(await note.isVisible())) await sidebar.getByRole("button", { name: "Create ticket" }).click();
  const long = `https://files.example/${"a".repeat(120)}`;
  await note.fill(long);
  await sidebar.getByRole("button", { name: "Add note" }).click();
  await sidebar.getByLabel("Add a tag").fill("t".repeat(70));
  await sidebar.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sidebar.getByRole("button", { name: /Remove tag t+/ })).toBeVisible();
  const text = sidebar.getByRole("listitem").filter({ hasText: long });
  await expect(text).toBeVisible();
  const edge = (await sidebar.boundingBox())!;
  const tooWide = await sidebar.locator("main *").evaluateAll((all, right) => all.filter((e) => e.getBoundingClientRect().right > right + 0.5).map((e) => `${e.tagName} ${e.className}`), edge.x + edge.width);
  expect(tooWide).toEqual([]);
});
