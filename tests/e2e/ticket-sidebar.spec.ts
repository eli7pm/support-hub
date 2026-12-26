import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 900 } });

test("ask in Slack from a ticket, get a live reply, and unlink", async ({ page, context }) => {
  await page.goto("/demo");
  const sidebar = page.frameLocator("iframe");
  const [consent] = await Promise.all([context.waitForEvent("page"), sidebar.getByRole("link", { name: "Connect Slack" }).click()]);
  await consent.getByRole("link", { name: "Continue as Sam Rivera" }).click();
  await expect(consent.getByRole("heading", { name: "Slack is connected" })).toBeVisible();
  // The sidebar notices by itself, even before you go back to the ticket.
  await expect(sidebar.getByLabel("Your question")).toBeVisible();
  await consent.close();

  const question = sidebar.getByLabel("Your question");
  await question.pressSequentially("Seen this, @pri");
  await sidebar.getByRole("button", { name: "@Priya" }).click();
  await sidebar.getByRole("button", { name: "Mention someone" }).click();
  await expect(sidebar.getByRole("button", { name: "@channel" })).toBeHidden();
  await sidebar.getByRole("button", { name: "@on-call" }).click();
  await question.pressSequentially(":tad");
  await sidebar.getByRole("button", { name: ":tada:" }).click();
  await expect(question).toHaveValue("Seen this, @Priya @on-call 🎉 ");
  await sidebar.getByRole("button", { name: "Start thread" }).click();
  await expect(sidebar.getByText("I can reproduce it, looking now 👀")).toBeVisible();
  await expect(sidebar.getByText("1 new")).toBeVisible();
  await expect(page.getByText("Slack thread started in #engineering-help")).toBeVisible();
  await expect(page.locator("[data-internal]")).toHaveCount(1);

  await sidebar.getByRole("button", { name: "Mark as read" }).click();
  await expect(sidebar.getByText("1 new")).toBeHidden();
  const thread = sidebar.getByRole("button", { name: "#engineering-help" });
  await thread.click();
  await expect(sidebar.getByText("I can reproduce it")).toBeHidden();
  await thread.click();
  await sidebar.getByRole("button", { name: "Unlink" }).click();
  await expect(sidebar.getByText("I can reproduce it")).toBeHidden();
  await expect(page.getByText("Slack thread unlinked")).toBeVisible();
});

test("suggest ticket fields and apply them", async ({ page }) => {
  await page.goto("/demo");
  const sidebar = page.frameLocator("iframe");
  await sidebar.getByRole("button", { name: "Suggest fields" }).click();
  await expect(sidebar.getByText("The export fails partway through.")).toBeVisible();
  await sidebar.getByRole("button", { name: "Apply all" }).click();
  await expect(sidebar.getByText("Applied", { exact: true })).toHaveCount(2);
  await expect(page.locator("dl")).toContainText("Category");
  await expect(page.locator("dd").filter({ hasText: /^high$/i })).toBeVisible();
});
