import { test, expect } from "@playwright/test";
import path from "node:path";

test("real upload, worker indexing and source viewer", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Knowledge Assistant" }),
  ).toBeVisible();
  await page
    .getByLabel("Upload PDF")
    .setInputFiles(path.resolve("../examples/procurement_sample.pdf"));
  await expect(page.getByText("2 pages · indexed").first()).toBeVisible({
    timeout: 120_000,
  });
  // Clicking the name selects the document as the question scope.
  await page
    .getByRole("button", { name: "procurement_sample.pdf", exact: true })
    .click();
  await expect(page.getByLabel("Document scope")).toHaveValue(
    (await page.getByLabel("Document scope").inputValue()) || "",
  );
  // The dedicated view button opens the original PDF in the source panel.
  await page
    .getByRole("button", { name: "View PDF of procurement_sample.pdf" })
    .click();
  await expect(page.getByLabel("Source viewer")).toBeVisible();
  const link = await page
    .getByRole("link", { name: "Open PDF" })
    .getAttribute("href");
  const source = await request.get(link!);
  expect(source.ok()).toBeTruthy();
  expect(source.headers()["content-type"]).toContain("application/pdf");
  await page.getByRole("button", { name: "Close source" }).click();
  await page.screenshot({
    path: "test-results/workspace-desktop.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

for (const width of [320, 375, 768, 1024, 1440]) {
test(`workspace, documents and chat history fit at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 880 });
  await page.goto("/");
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const sidebar = page.getByRole("complementary", { name: "Documents and tools" });
  const toggle = page.getByRole("button", { name: "Documents", exact: true });
  if (width <= 880) {
    await expect(sidebar).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByRole("button", { name: /Add a document/ })).toBeVisible();
    expect(await fits()).toBeTruthy();
    await toggle.click();
    await expect(sidebar).toBeHidden();
  } else {
    await expect(sidebar).toBeVisible();
  }
  for (const name of ["Knowledge Assistant", "Coding Assistant", "General AI"]) {
    await page.getByRole("tab", { name }).click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    expect(await fits()).toBeTruthy();
  }
  await page.getByRole("button", { name: "Chat history" }).click();
  await expect(page.getByRole("heading", { name: "Chat history" })).toBeVisible();
  expect(await fits()).toBeTruthy();
});
}

test("chat deletion requires confirmation and persists on reload", async ({ page, request }) => {
  const question = "Does the test library have Martian tax records?";
  const upload = await request.post("/api/v1/documents", {
    multipart: {
      file: { name: "history-test.txt", mimeType: "text/plain",
        buffer: Buffer.from("Orion maintains a delivery schedule for its local warehouse.") },
    },
  });
  expect(upload.status()).toBe(202);
  const { document } = await upload.json();
  await page.goto("/");
  await page.getByLabel("Ask your documents").fill(question);
  await page.getByLabel("Document scope").selectOption(document.id);
  await page.getByLabel("Search method").selectOption("bm25");
  await page.getByRole("button", { name: "Ask question" }).click();
  await expect(page.getByRole("heading", { name: question })).toBeVisible();
  await page.getByRole("button", { name: "Chat history" }).click();
  const remove = page.getByRole("button", { name: `Delete chat ${question}` });
  page.once("dialog", (dialog) => dialog.dismiss());
  await remove.click();
  await expect(remove).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await remove.click();
  await expect(remove).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Chat history" }).click();
  const saved = await (await request.get("/api/v1/conversations")).json();
  expect(saved.some((chat: { title: string }) => chat.title === question)).toBe(false);
  await expect(remove).toHaveCount(0);
});

test("General AI and Coding Assistant save real Ollama responses", async ({ page }) => {
  test.skip(process.env.ADVANCED_RAG_E2E_MODEL !== "1", "Requires local Ollama.");
  const general = "Return only the word BLUE.";
  const coding = "Write a Python function add(a, b) that returns a + b. Use a fenced code block.";
  await page.goto("/");
  await page.getByRole("tab", { name: "General AI" }).click();
  await page.getByLabel("Your question").fill(general);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByLabel("Assistant answer").locator(".answer-body")).toContainText("BLUE", {
    timeout: 120_000,
  });

  await page.getByRole("tab", { name: "Coding Assistant" }).click();
  await page.getByLabel("Describe the coding task").fill(coding);
  await page.getByRole("button", { name: "Send code request" }).click();
  await expect(page.getByLabel("Coding answer").locator("pre")).toContainText("def add", {
    timeout: 120_000,
  });

  await page.getByRole("button", { name: "Chat history" }).click();
  await expect(page.getByRole("button", { name: new RegExp(general) }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp("Write a Python function") }).first())
    .toBeVisible();
});

test("wide answer tables and code scroll inside a 320px screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 880 });
  const code = `result = "${"a".repeat(160)}"`;
  await page.route("**/api/v1/assistant/chat", (route) => route.fulfill({
    json: {
      id: "example", conversation_id: "example", kind: "chat", task: "chat",
      question: "Show formatting examples.", status: "answered",
      answer: `| Name | Description | Output |\n| --- | --- | --- |\n| An extended header | A long explanation of the result | An example value |\n\n\`\`\`python\n${code}\n\`\`\``,
      sources: [], timings: { retrieval_ms: 0, generation_ms: 1, total_ms: 1 },
    },
  }));
  await page.goto("/");
  await page.getByRole("tab", { name: "General AI" }).click();
  await page.getByLabel("Your question").fill("Show formatting examples.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByLabel("Assistant answer").locator("pre")).toContainText(code);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
