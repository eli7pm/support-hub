import { expect, test } from "@playwright/test";

test.use({ baseURL: "http://localhost:4419" });

test("the hub page works with another component library", async ({ page }) => {
  await page.goto("/auth/google");
  await page.getByRole("link", { name: "Continue as Sam Rivera" }).click();
  await page.getByRole("link", { name: "Connect Slack" }).click();
  await page.getByRole("link", { name: "Continue as Sam Rivera" }).click();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveClass(/rt-Button/);
  await page.getByRole("combobox", { name: "Channel to allow" }).click();
  await page.getByRole("option", { name: "#billing" }).click();
  await page.getByRole("button", { name: "Allow #billing" }).click();
  await expect(page.getByRole("button", { name: "Remove #billing" })).toBeVisible();
  await page.getByLabel("Email to invite").fill("priya@acme.example");
  await page.getByLabel("Admin", { exact: true }).click();
  await page.getByRole("button", { name: "Invite" }).click();
  await expect(page.getByRole("status")).toHaveText("Sent priya@acme.example a Slack message.");
});

test("so does the ticket sidebar", async ({ page }) => {
  await page.goto("/demo");
  const sidebar = page.frameLocator("iframe");
  await sidebar.getByRole("button", { name: "Suggest fields" }).click();
  await expect(sidebar.getByRole("button", { name: "Apply all" })).toHaveClass(/rt-Button/);
  const question = sidebar.getByLabel("Your question");
  await sidebar.getByRole("link", { name: "Connect Slack" }).or(question).first().waitFor();
  if (!(await question.isVisible())) {
    const [consent] = await Promise.all([page.context().waitForEvent("page"), sidebar.getByRole("link", { name: "Connect Slack" }).click()]);
    await consent.getByRole("link", { name: "Continue as Sam Rivera" }).click();
  }
  await question.fill("Seen this?");
  await sidebar.getByRole("button", { name: "Start thread" }).click();
  const thread = sidebar.getByRole("article").getByRole("button", { expanded: true });
  await expect(thread).toHaveClass(/rt-Button/);
  await thread.click();
  await expect(thread).toBeHidden();
  await expect(sidebar.getByRole("button", { name: "Unlink" })).toBeHidden();
});
