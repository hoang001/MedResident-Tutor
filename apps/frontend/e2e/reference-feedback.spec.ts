import {expect, test} from "@playwright/test";
import {apiBase} from "./helpers";

const password = "BrowserFixtureOnly123!";
const teaching = process.env.E2E_FEEDBACK_MODE === "teaching_model";

test("submit and reopen the saved rubric, reference answer and evidence", async ({page, request}) => {
  const api = (path: string) => apiBase + path;
  const login = await request.post(api("/auth/login"), {
    data: {email: "fixture-admin@example.com", password},
  });
  expect(login.ok()).toBeTruthy();
  const headers = {Authorization: `Bearer ${(await login.json()).access_token}`};
  const title = teaching ? "Câu hỏi kiểm thử Teaching" : "Câu hỏi kiểm thử đối chiếu nguồn";
  const reference = "Đáp án tổng hợp dùng để kiểm tra luồng phản hồi.";
  const created = await request.post(api("/admin/questions"), {
    headers,
    data: {
      content: title,
      reference_answer: reference,
      rubric_name: "Tiêu chí kiểm thử",
      max_score: 1,
      criteria: [{description: "Trình bày ý chính từ nguồn mẫu.", max_score: 1, source_unit_ids: ["FIXTURE_SU_A"]}],
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const question = await created.json();
  const published = await request.patch(api(`/admin/questions/${question.question_id}/availability`), {
    headers,
    data: {version: question.version, is_available: true},
  });
  expect(published.ok(), await published.text()).toBeTruthy();

  await page.goto(`/login?next=${encodeURIComponent(`/learn?question=${question.question_id}`)}`);
  await page.getByLabel("Email", {exact: true}).fill("first@example.com");
  await page.getByLabel("Mật khẩu", {exact: true}).fill(password);
  await page.getByRole("button", {name: "Đăng nhập", exact: true}).click();
  const answer = page.getByLabel("Câu trả lời", {exact: true});
  await expect(answer).toBeEnabled();
  await expect(page.getByText(reference, {exact: true})).toHaveCount(0);
  await expect(page.getByText("Trình bày ý chính từ nguồn mẫu.", {exact: true})).toHaveCount(0);
  await answer.fill("Câu trả lời tổng hợp cho kiểm thử.");
  const saved = page.waitForResponse(r => r.url().endsWith("/practice/attempts") && r.request().method() === "POST");
  await page.getByRole("button", {name: "Gửi câu trả lời", exact: true}).click();
  const result = page.getByTestId("practice-result");
  await expect(result).toBeVisible();
  const attempt = await (await saved).json();
  expect(attempt.execution_mode).toBe("mock");
  if (teaching) {
    expect(attempt.status).toBe("teaching_failed");
    expect(attempt.medical_evaluation.total_score).toBe(0);
    const retry = page.waitForResponse(r => r.url().endsWith(`/attempts/${attempt.id}/retry`));
    await page.getByRole("button", {name: "Thử lại phản hồi", exact: true}).click();
    const recovered = await (await retry).json();
    expect(recovered.status).toBe("completed");
    expect(recovered.provider_metadata.medical).toEqual(attempt.provider_metadata.medical);
    await expect(result.getByRole("heading", {name: "Phản hồi Teaching mô phỏng"})).toBeVisible();
  } else {
    expect(attempt.status).toBe("completed");
    expect(attempt.feedback_source).toBe("approved_reference");
    expect(attempt.teaching_feedback).toBeNull();
    expect(attempt.provider_metadata.teaching).toBeUndefined();
    await expect(result.getByText("Chưa đạt", {exact: true})).toBeVisible();
    await expect(result.getByText(/Teaching/)).toHaveCount(0);
  }
  await expect(result.getByText(reference, {exact: true})).toBeVisible();
  await page.getByRole("link", {name: "Mở trong lịch sử"}).click();
  await expect(page).toHaveURL(new RegExp(`/history\\?attempt=${attempt.id}$`));
  await expect(result.getByText(reference, {exact: true})).toBeVisible();
  if (teaching) await result.locator("details.source-details").last().locator("summary").click();
  else await result.getByRole("link", {name: "Đoạn nguồn 1"}).click();
  await expect(result.locator("blockquote")).toBeVisible();
  await expect(result.getByText(/Trang PDF/)).toBeVisible();
  if (!teaching && process.env.E2E_SCREENSHOT_DIR) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({width, height: 1000});
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo({top: 0, behavior: "instant"});
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      await page.screenshot({path: `${process.env.E2E_SCREENSHOT_DIR}/reference-result-${width}.png`, fullPage: true});
    }
  }
});
