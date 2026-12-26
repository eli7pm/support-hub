import { expect, test } from "@playwright/test";

test("an admin signs in, allows a channel and invites someone", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Sign in with Google" }).click();
  await page.getByRole("link", { name: "Continue as Lena Ortiz" }).click();
  await expect(page.getByText("Signed in as Lena Ortiz.")).toBeVisible();
  await page.getByRole("link", { name: "Connect Slack" }).click();
  await page.getByRole("link", { name: "Continue as Lena Ortiz" }).click();
  await page.goto("/");
  await page.getByRole("button", { name: "Allow #billing" }).click();
  await expect(page.getByRole("button", { name: "Remove #billing" })).toBeVisible();
  await page.getByLabel("Mention to allow").selectOption({ label: "@billing-team" });
  await page.getByRole("button", { name: "Allow @billing-team" }).click();
  await page.getByRole("button", { name: "Remove @billing-team" }).click();
  await expect(page.getByRole("button", { name: "Remove @billing-team" })).toBeHidden();
  await page.getByLabel("Email to invite").fill("priya@acme.example");
  await page.getByRole("button", { name: "Invite" }).click();
  await expect(page.getByRole("status")).toHaveText("Sent priya@acme.example a Slack message.");
  await page.getByRole("button", { name: "Remove #billing" }).click();
  await expect(page.getByRole("button", { name: "Remove #billing" })).toBeHidden();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in with Google" })).toBeVisible();
});

test("someone who isn't an admin sees no admin tools", async ({ page }) => {
  await page.goto("/auth/google");
  await page.getByRole("link", { name: "Continue as Priya Shah" }).click();
  await expect(page.getByText("Signed in as Priya Shah.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "People" })).toBeHidden();
});
