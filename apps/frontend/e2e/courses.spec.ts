import {expect, test} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {apiBase} from "./helpers";

const questionId = "ORTHO_B21CN1_Q_0001";
const password = "BrowserFixtureOnly123!";

test("course entrance, scoped practice, progress and saved history", async ({page, request}) => {
  const signIn = async (email: string) => {
    const response = await request.post(apiBase + "/auth/login", {data: {email, password}});
    expect(response.ok()).toBeTruthy();
    return {Authorization: `Bearer ${(await response.json()).access_token}`};
  };
  const admin = await signIn("fixture-admin@example.com");
  const other = await signIn("second@example.com");
  const email = `course-${randomUUID()}@example.com`;
  const register = await request.post(apiBase + "/auth/register", {
    data: {email, password, full_name: "Kiểm thử học phần"},
  });
  expect(register.status()).toBe(201);
  const student = await signIn(email);
  const body = {
    content: "Bài tổng hợp ngoài học phần",
    reference_answer: "Đáp án riêng của bài tổng hợp",
    rubric_name: "Rubric fixture",
    max_score: 1,
    criteria: [{description: "Ý cần đạt trong fixture", max_score: 1, source_unit_ids: ["FIXTURE_SU_A"]}],
  };
  const create = await request.post(apiBase + "/admin/questions", {headers: admin, data: body});
  expect(create.status(), await create.text()).toBe(201);
  const draft = await create.json();
  expect((await request.get(apiBase + "/practice/questions/" + draft.question_id, {headers: student})).status()).toBe(404);
  const publish = await request.patch(apiBase + `/admin/questions/${draft.question_id}/availability`, {
    headers: admin, data: {version: draft.version, is_available: true},
  });
  expect(publish.ok()).toBeTruthy();
  expect((await request.get(apiBase + "/admin/questions-without-course", {headers: student})).status()).toBe(403);
  const unassigned = await request.get(apiBase + "/admin/questions-without-course", {headers: admin});
  expect((await unassigned.json()).map((item: {question_id: string}) => item.question_id)).toContain(draft.question_id);

  await page.goto("/login");
  await page.getByLabel("Email", {exact: true}).fill(email);
  await page.getByLabel("Mật khẩu", {exact: true}).fill(password);
  await page.getByRole("button", {name: "Đăng nhập", exact: true}).click();
  await expect(page).toHaveURL(/\/courses$/);
  await expect(page.getByText("27 học phần", {exact: true})).toBeVisible();
  await expect(page.getByText("Đã luyện 0/1 bài", {exact: true})).toBeVisible();
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.screenshot({path: `${process.env.E2E_SCREENSHOT_DIR}/courses-desktop.png`});
  }
  const search = page.getByLabel("Tìm theo mã hoặc tên học phần");
  await search.fill("chan thuong chinh hinh chi tren");
  await expect(page.getByText("1 học phần", {exact: true})).toBeVisible();
  await page.getByRole("link", {name: "Vào học phần B21CN7", exact: true}).click();
  await expect(page.getByRole("heading", {name: "Học phần chưa có bài tập phát hành"})).toBeVisible();
  await page.getByRole("link", {name: "Xem các học phần"}).click();
  await page.getByRole("link", {name: "Vào học phần B21CN1", exact: true}).click();
  await expect(page.getByText(/1 bài phù hợp/)).toBeVisible();
  await expect(page.getByText(body.content, {exact: true})).toHaveCount(0);
  const direct = await request.get(apiBase + "/practice/questions/" + questionId, {headers: student});
  const learnerQuestion = await direct.json();
  expect(learnerQuestion.course_codes).toEqual(["B21CN1"]);
  expect(learnerQuestion).not.toHaveProperty("reference_answer");
  expect(learnerQuestion).not.toHaveProperty("rubric");
  expect(learnerQuestion).not.toHaveProperty("evidence");
  await page.setViewportSize({width: 390, height: 844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.E2E_SCREENSHOT_DIR) {
    await page.screenshot({path: `${process.env.E2E_SCREENSHOT_DIR}/course-mobile.png`, fullPage: true});
  }
  await page.getByRole("link", {name: "Mở bài", exact: true}).click();
  await expect(page).toHaveURL(new RegExp(`/learn\\?question=${questionId}`));
  await expect(page.getByRole("navigation", {name: "Đường dẫn"}).getByRole("link", {name: "B21CN1"})).toBeVisible();
  await page.getByLabel("Câu trả lời", {exact: true}).fill("Câu trả lời tổng hợp chỉ dùng kiểm thử.");
  const savedResponse = page.waitForResponse(r => r.url().endsWith("/practice/attempts") && r.request().method() === "POST");
  await page.getByRole("button", {name: "Gửi câu trả lời", exact: true}).click();
  const attempt = await (await savedResponse).json();
  expect(attempt.execution_mode).toBe("mock");
  expect(attempt.status).toBe("completed");
  expect((await request.get(apiBase + `/practice/attempts/${attempt.id}`, {headers: other})).status()).toBe(404);
  await expect(page.getByTestId("practice-result")).toBeVisible();
  await page.getByRole("navigation", {name: "Đường dẫn"}).getByRole("link", {name: "B21CN1"}).click();
  await expect(page).toHaveURL(/\/courses\?code=B21CN1$/);
  await page.getByRole("combobox", {name: "Tự luyện", exact: true}).selectOption("yes");
  await expect(page.getByText(/1 bài phù hợp/)).toBeVisible();
  await page.getByRole("combobox", {name: "Tự luyện", exact: true}).selectOption("no");
  await expect(page.getByText(/0 bài phù hợp/)).toBeVisible();
  await page.locator(`a[href="/history?attempt=${attempt.id}&course=B21CN1"]`).click();
  await expect(page.getByTestId("practice-result")).toBeVisible();
  const read = await request.get(apiBase + `/practice/attempts/${attempt.id}`, {headers: student});
  expect(await read.json()).toEqual(attempt);
});
