import {readFileSync,writeFileSync} from "node:fs";
import {expect,test,Page} from "@playwright/test";
import {randomUUID} from "node:crypto";

const web=process.env.KG_BROWSER_WEB||"http://host.docker.internal:18181";
const backend=process.env.KG_BROWSER_API||"http://kg-admin-check-api:8000/api/v1";
const output=process.env.KG_BROWSER_OUTPUT||"/workspace/data/kg-admin-checks";
const password="KGBrowserFixture123!";
const blank={action:"create",target:"",related:"",kind:"",name:"",aliases:[],unit:"",excerpt:"",condition:"",revision:"",impact:""};

async function login(page:Page, api=backend, readOnly=false) {
  await page.route("http://localhost:18180/api/v1/**",route=>{
    const request=route.request();
    const path=new URL(request.url()).pathname;
    if(readOnly&&request.method()!=="GET"&&!/\/(auth\/login|kg\/region-links)$/.test(path))return route.abort();
    return route.continue({url:request.url().replace("http://localhost:18180/api/v1",api)});
  });
  await page.goto(web+"/login");
  await page.getByLabel("Email",{exact:true}).fill("kg-check-admin@example.com");
  await page.getByLabel("Mật khẩu",{exact:true}).fill(password);
  await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
  await expect(page).not.toHaveURL(/login/);
}
async function search(page:Page,value:string) {
  await page.getByLabel("Tên, bí danh hoặc ID").fill(value);
  await page.getByRole("button",{name:"Tìm node",exact:true}).click();
}
async function saveChange(page:Page) {
  await page.getByRole("button",{name:"Xem trước thay đổi",exact:true}).click();
  const saving=page.waitForResponse(r=>r.url().endsWith("/apply")&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Lưu vào KG"}).click();
  const response=await saving;
  expect(response.ok(),await response.text()).toBeTruthy();
  await expect(page.getByRole("button",{name:"Lưu vào KG"})).toHaveCount(0);
}
async function neo4j(request:import("@playwright/test").APIRequestContext,statement:string,parameters:object) {
  const endpoint=process.env.KG_BROWSER_NEO4J_HTTP;
  if(!endpoint)return undefined;
  const response=await request.post(endpoint,{headers:{Authorization:"Basic "+Buffer.from(process.env.KG_BROWSER_NEO4J_AUTH||"").toString("base64")},
    data:{statements:[{statement,parameters}]}});
  expect(response.ok()).toBeTruthy();
  const result=await response.json();
  expect(result.errors).toEqual([]);
  return result.results[0].data.map((r:{row:unknown[]})=>r.row);
}

async function editSelect(page:Page) {
  await page.locator("summary").filter({hasText:"Duyệt hoặc chỉnh sửa"}).click();
}

test.describe.configure({mode:"serial"});
let source:string, excerpt:string, existing:string;
test("upload, checkpoint, review and apply against isolated graph",async({page,request})=>{
  const loginResponse=await request.post(backend+"/auth/login",{data:{email:"kg-check-learner@example.com",password}});
  expect(loginResponse.ok()).toBeTruthy();
  const learner=(await loginResponse.json()).access_token;
  expect((await request.get(backend+"/admin/kg/nodes")).status()).toBe(401);
  expect((await request.get(backend+"/admin/kg/nodes",{headers:{Authorization:"Bearer "+learner}})).status()).toBe(403);
  await login(page);
  const token=await page.evaluate(()=>localStorage.getItem("access_token"));
  const headers={Authorization:"Bearer "+token};
  const count=async()=> (await (await request.get(backend+"/admin/kg/nodes",{headers})).json()).total;
  const baseline=await count();
  await page.goto(web+"/admin/kg/import");
  await expect(page.getByRole("heading",{name:"Nhập tài liệu vào KG"})).toBeVisible();
  excerpt="Đoạn tổng hợp mô phỏng để kiểm tra provenance và đường duyệt.";
  const label="Nguyên tắc fixture "+randomUUID().slice(0,8);
  await page.getByLabel("File PDF có chữ, DOCX hoặc TXT").setInputFiles({name:"review.txt",mimeType:"text/plain",buffer:Buffer.from("KG-TEST: "+label+"\n"+excerpt)});
  await page.getByLabel("Tên tài liệu").fill("Tài liệu KG fixture");
  await page.getByRole("button",{name:"Lưu tài liệu"}).click();
  await expect(page.getByText(/Đã lưu nguồn SRC_KG/)).toBeVisible();
  await page.getByRole("button",{name:"Xem quy mô"}).click();
  await expect(page.getByText(/1 đoạn · tối đa 2/)).toBeVisible();
  await page.getByRole("button",{name:"Phân tích",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Tạo node · "+label})).toBeVisible({timeout:30000});
  expect(await count()).toBe(baseline);
  const units=(await (await request.get(backend+"/admin/kg/source-units",{headers})).json()).units;
  const unit=units.find((item:{content:string})=>item.content.includes(label));
  source=unit.id;
  const original=await request.get(backend+"/admin/kg/source/"+unit.source_id,{headers});
  expect(await original.text()).toContain(label);
  await editSelect(page);
  await page.screenshot({path:output+"/view-review.png",fullPage:true});
  await page.getByRole("button",{name:"Chấp nhận",exact:true}).click();
  await page.getByRole("checkbox",{name:"Chọn để áp dụng"}).check();
  expect(await count()).toBe(baseline);
  await page.getByRole("button",{name:"Xem bộ thay đổi (1)"}).click();
  const apply=page.waitForResponse(r=>r.url().endsWith("/apply")&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Áp dụng đã chọn"}).click();
  const response=await apply;
  expect(response.ok()).toBeTruthy();
  existing=(await response.json()).data.plans[0].id;
  const recorded=response.request().postDataJSON();
  expect((await request.post(backend+"/admin/kg/apply",{headers,data:recorded})).ok()).toBeTruthy();
  await page.getByRole("link",{name:"Về đồ thị tri thức"}).click();
  await search(page,label);
  await expect(page.getByRole("button",{name:label,exact:true}).first()).toBeVisible();
});
test("create, rename, link, expand, preview, edit and delete a fixture",async({page,request})=>{
  await login(page);
  await page.goto(web+"/admin/kg");
  await search(page,"Xử trí da bị lột rời");
  await page.getByRole("button",{name:"Xử trí da bị lột rời",exact:true}).first().click();
  await expect(page.getByRole("heading",{name:"Xử trí da bị lột rời",exact:true,level:2})).toBeVisible();
  await expect(page.getByText(/Trang in/).first()).toBeVisible();
  const title="Điều kiện fixture "+randomUUID().slice(0,8);
  await page.getByRole("button",{name:"Thêm node"}).click();
  await page.locator("form").filter({hasText:"Thêm node"}).locator("select").first().selectOption("Condition");
  await page.getByLabel("Tên node",{exact:true}).fill(title);
  await page.getByLabel("ID đơn vị nguồn").fill(source);
  await page.getByLabel("Đoạn trích nguyên văn").fill(excerpt);
  await saveChange(page);
  await expect(page.getByRole("heading",{name:title,exact:true,level:2})).toBeVisible();
  const token=await page.evaluate(()=>localStorage.getItem("access_token"));
  const headers={Authorization:"Bearer "+token};
  const rows=await (await request.get(backend+"/admin/kg/nodes?q="+encodeURIComponent(title),{headers})).json();
  const {id,revision}=rows.nodes[0];
  await page.getByRole("button",{name:"Sửa node"}).click();
  await page.getByLabel("Tên node",{exact:true}).fill(title+" đã đổi");
  await saveChange(page);
  await expect(page.getByRole("heading",{name:title+" đã đổi",exact:true,level:2})).toBeVisible();
  const apply=async(data:object)=>request.post(backend+"/admin/kg/apply",{headers,data:{change_set_id:randomUUID(),changes:[{...blank,...data}]}});
  expect((await apply({action:"edit",target:id,revision,name:title})).status()).toBe(409);
  expect((await apply({action:"edge",target:existing,related:id,kind:"GUIDED_BY",unit:source,excerpt})).status()).toBe(422);
  await page.getByRole("button",{name:"Thêm quan hệ"}).click();
  await page.getByLabel("Loại quan hệ").selectOption("GUIDED_BY");
  await page.getByLabel("Node đích").fill(existing);
  await page.getByLabel("ID đơn vị nguồn").fill(source);
  await page.getByLabel("Đoạn trích nguyên văn").fill(excerpt);
  await saveChange(page);
  await expect(page.getByRole("button",{name:"Đi ra · GUIDED_BY"})).toBeVisible();
  await page.getByRole("button",{name:"Đặt làm tâm"}).click();
  await page.getByRole("button",{name:/Mở rộng kết nối|Tải thêm kết nối/}).click();
  await expect(page.getByText("2 node · 1 cạnh trong hình")).toBeVisible();
  const drawn=()=>canvasEdges(page);
  await expect.poll(async()=> (await drawn()).length).toBe(1);
  const edgeId=(await drawn())[0][0];
  await pointAt(page,(await drawn())[0][4],true);
  await expect(page.getByRole("heading",{name:"GUIDED_BY",exact:true})).toBeVisible();
  await page.screenshot({path:output+"/view-crud-edge.png",fullPage:true});
  await page.getByRole("button",{name:"Sửa cạnh"}).click();
  await page.getByLabel("Điều kiện",{exact:true}).fill("Điều kiện kỹ thuật fixture");
  await saveChange(page);
  await expect(page.locator("p").getByText("Điều kiện kỹ thuật fixture",{exact:true})).toBeVisible();

  const confirmed=await neo4j(request,"MATCH (n {id:$id})-[r {id:$rid}]->(b) RETURN n.name,r.condition,b.id", {id,rid:edgeId});
  if(confirmed)expect(confirmed).toEqual([[title+" đã đổi","Điều kiện kỹ thuật fixture",existing]]);
  const parallel=await apply({action:"edge",target:id,related:existing,kind:"GUIDED_BY",condition:"Điều kiện song song",unit:source,excerpt});
  expect(parallel.ok()).toBeTruthy();
  const parallelId=(await parallel.json()).data.plans[0].id;
  await page.getByRole("button",{name:/Mở rộng kết nối|Tải thêm kết nối/}).click();
  await expect.poll(async()=> (await drawn()).length).toBe(2);
  expect((await drawn())[0][4]).not.toEqual((await drawn())[1][4]);
  await page.getByRole("button",{name:"Sửa đoạn này"}).click();
  const composition="Nội dung tổng hợp của giảng viên trong môi trường kiểm thử biệt lập.";
  await page.getByLabel("Nội dung giảng viên biên soạn").fill(composition);
  await saveChange(page);
  await expect(page.getByText(composition,{exact:true})).toBeVisible();
  const failed=await apply({action:"edit",target:id,revision,name:"Không được ghi đè"});
  expect(failed.status()).toBe(409);
  const links=(await (await request.get(backend+"/admin/kg/nodes/"+id+"?direction=out&relation=GUIDED_BY",{headers})).json()).edges;
  expect(links).toHaveLength(2);
  const second=links.find((e:{id:string})=>e.id===parallelId);
  const impact=(await (await request.get(backend+"/admin/kg/impact/"+parallelId+"?relation=true",{headers})).json()).impact;
  expect((await apply({action:"delete_edge",target:parallelId,revision:second.revision,impact})).ok()).toBeTruthy();
  await page.getByRole("button",{name:"Đặt làm tâm"}).click();
  await page.getByRole("button",{name:/Mở rộng kết nối|Tải thêm kết nối/}).click();
  await expect.poll(async()=> (await drawn()).length).toBe(1);
  await page.getByRole("button",{name:"Cây",exact:true}).click();
  await page.getByRole("button",{name:"Mở nhánh",exact:true}).first().click();
  await expect(page.getByRole("button",{name:/→ GUIDED_BY/}).first()).toBeVisible();
  await page.getByRole("button",{name:"Mở nhánh",exact:true}).first().click();
  await expect(page.getByText(/Đã gặp trên nhánh/)).toBeVisible();
  await page.screenshot({path:output+"/view-crud-tree.png",fullPage:true});
  await page.getByRole("button",{name:"Gập nhánh",exact:true}).first().click();
  await page.getByRole("button",{name:"Xem node đã chọn trên đồ thị"}).click();
  await expect.poll(async()=> (await drawn()).length).toBe(1);
  await page.screenshot({path:output+"/view-crud-desktop.png",fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:output+"/view-crud-mobile.png",fullPage:true});
  await page.reload();
  await search(page,title+" đã đổi");
  await page.getByRole("button",{name:title+" đã đổi",exact:true}).first().click();
  await page.getByRole("button",{name:/Đi ra · GUIDED_BY/}).click();
  await expect(page.locator("p").getByText("Điều kiện kỹ thuật fixture",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Xem trước khi xóa",exact:true}).click();
  await expect(page.getByText(/1 cạnh đi kèm/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Xác nhận xóa"})).toBeDisabled();
  await page.getByRole("button",{name:"Hủy",exact:true}).click();
  await page.getByRole("button",{name:"Xem trước khi xóa cạnh"}).click();
  const deleteEdge=page.waitForResponse(r=>r.url().endsWith("/apply")&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Xác nhận xóa"}).click();
  expect((await deleteEdge).ok()).toBeTruthy();
  await expect(page.getByRole("button",{name:/Đi ra · GUIDED_BY/})).toHaveCount(0);
  await page.getByRole("button",{name:"Xem trước khi xóa",exact:true}).click();
  const deleting=page.waitForResponse(r=>r.url().endsWith("/apply")&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Xác nhận xóa"}).click();
  expect((await deleting).ok()).toBeTruthy();
  expect((await request.get(backend+"/admin/kg/nodes/"+id,{headers})).status()).toBe(404);
  expect((await request.get(backend+"/admin/kg/nodes/"+existing,{headers})).ok()).toBeTruthy();
  const skill=await apply({action:"create",kind:"Skill",skill_kind:"practical",name:"Kỹ năng fixture "+randomUUID(),unit:source,excerpt});
  expect(skill.ok()).toBeTruthy();
  const skillId=(await skill.json()).data.plans[0].id;
  expect(skillId).toMatch(/^SK_/);
  const skillResult=await neo4j(request,"MATCH (n:Skill {id:$id}) RETURN n.kind",{id:skillId});
  if(skillResult)expect(skillResult).toEqual([["practical"]]);
  const skillImpact=(await (await request.get(backend+"/admin/kg/impact/"+skillId,{headers})).json());
  expect((await apply({action:"delete",target:skillId,revision:skillImpact.target.revision,impact:skillImpact.impact})).ok()).toBeTruthy();
  const learnerLogin=await request.post(backend+"/auth/login",{data:{email:"kg-check-learner@example.com",password}});
  const learner=(await learnerLogin.json()).access_token;
  expect((await request.post(backend+"/admin/kg/apply",{headers:{Authorization:"Bearer "+learner},data:{change_set_id:randomUUID(),changes:[blank]}})).status()).toBe(403);
  const deleted=await neo4j(request,"OPTIONAL MATCH (n {id:$id}) OPTIONAL MATCH ()-[r {id:$rid}]->() RETURN count(n),count(r)",{id,rid:edgeId});
  if(deleted)expect(deleted).toEqual([[0,0]]);
  await page.screenshot({path:output+"/view-crud-crud.png",fullPage:true});
});

type Point={x:number;y:number};
type Relationship={id:string;source:string;type:string;target:string};
const canvasHost=(page:Page)=>page.getByLabel("Đồ thị vùng lân cận");
async function canvasNodes(page:Page):Promise<[string,Point][]> {
  return JSON.parse(await canvasHost(page).getAttribute("data-graph-nodes")||"[]");
}
async function canvasEdges(page:Page):Promise<[string,string,string,string,Point][]> {
  return JSON.parse(await canvasHost(page).getAttribute("data-graph-edges")||"[]");
}
async function pointAt(page:Page,point:Point,click=false) {
  await canvasHost(page).scrollIntoViewIfNeeded();
  const box=(await canvasHost(page).boundingBox())!;
  if(click)await page.mouse.click(box.x+point.x,box.y+point.y);
  else await page.mouse.move(box.x+point.x,box.y+point.y);
}
const tuples=(rows:Relationship[])=>rows.map(e=>JSON.stringify([e.id,e.source,e.type,e.target])).sort();

test("live Neo4j, API and Cytoscape agree on directed IDs",async({page,request})=>{
  const api=process.env.KG_BROWSER_LIVE_API;
  test.skip(!api,"requires a live Neo4j read baseline");
  const baseline=JSON.parse(readFileSync(output+"/view-neo4j-baseline.json","utf8")) as {
    root:string;name:string;total:number;nodes:string[];incident:Relationship[];canvas:Relationship[];
  }[];
  await login(page,api,true);
  await page.goto(web+"/admin/kg");
  const token=await page.evaluate(()=>localStorage.getItem("access_token"));
  const headers={Authorization:"Bearer "+token};
  const results=[];
  for(const row of baseline){
    await search(page,row.root);
    await page.getByRole("button",{name:row.name,exact:true}).first().click();
    const detail=await (await request.get(api+"/admin/kg/nodes/"+row.root,{headers})).json();
    expect(tuples(detail.edges)).toEqual(tuples(row.incident));
    expect([detail.node.id,...detail.neighbours.map((n:{id:string})=>n.id)].sort()).toEqual(row.nodes);
    const apiRegion=await (await request.post(api+"/admin/kg/region-links",{headers,data:{ids:row.nodes}})).json();
    expect(tuples(apiRegion.edges)).toEqual(tuples(row.canvas));
    await expect.poll(async()=> (await canvasNodes(page)).map(([id])=>id).sort()).toEqual(row.nodes);
    await expect.poll(async()=> (await canvasEdges(page)).map(e=>JSON.stringify(e.slice(0,4))).sort()).toEqual(tuples(row.canvas));
    results.push({root:row.root,name:row.name,neo4jTotal:row.total,api:detail.edges,region:apiRegion.edges,rendererNodes:await canvasNodes(page),rendererEdges:await canvasEdges(page)});
    if(!row.total)await expect(page.getByText("Node này không có quan hệ trong Neo4j.")).toBeVisible();
    if(row.name==="Trật khớp vai"){
      const el=canvasHost(page);
      const nodes=await canvasNodes(page);
      const root=nodes.find(([id])=>id===row.root)!;
      await pointAt(page,root[1]);
      await expect(page.locator("output")).toHaveText(row.name);
      const box=(await el.boundingBox())!;
      await page.mouse.down();
      await page.mouse.move(box.x+root[1].x+22,box.y+root[1].y+20,{steps:5});
      await page.mouse.up();
      await expect.poll(async()=> (await canvasNodes(page)).find(([id])=>id===row.root)?.[1]).not.toEqual(root[1]);
      await page.getByRole("button",{name:/Mở rộng kết nối|Tải thêm kết nối/}).click();
      await expect(page.getByText("Đang tải từ Neo4j…")).toHaveCount(0);
      await page.getByRole("button",{name:/Mở rộng kết nối|Tải thêm kết nối/}).click();
      await expect.poll(async()=> (await canvasEdges(page)).map(e=>JSON.stringify(e.slice(0,4))).sort()).toEqual(tuples(row.canvas));
      await page.getByRole("button",{name:"Đóng chi tiết"}).click();
      await page.getByRole("button",{name:"Vừa khung"}).click();
      const edges=await canvasEdges(page);
      let picked="";
      for(const edge of edges){
        await pointAt(page,edge[4]);
        const label=await page.locator("output").textContent({timeout:800}).catch(()=>"");
        if(label&&edges.some(e=>e[2]===label)){
          await pointAt(page,edge[4],true);
          picked=label;
          break;
        }
      }
      expect(picked).not.toBe("");
      await page.getByRole("button",{name:"Mở chi tiết"}).click();
      await expect(page.getByRole("heading",{name:picked,exact:true})).toBeVisible();
      await page.screenshot({path:output+"/view-live-inspector.png",fullPage:true});
      const zoom=await el.getAttribute("data-graph-zoom");
      await el.hover({position:{x:80,y:80}});
      await page.mouse.wheel(0,-150);
      await expect(el).not.toHaveAttribute("data-graph-zoom",zoom!);
      await page.getByRole("combobox",{name:"Bố cục đồ thị"}).selectOption("breadthfirst");
      await page.getByRole("combobox",{name:"Bố cục đồ thị"}).selectOption("cose");
      await page.getByRole("button",{name:"Toàn màn hình"}).click();
      await page.screenshot({path:output+"/view-live-fullscreen.png",fullPage:true});
      await page.keyboard.press("Escape");
      await page.getByLabel("Lọc quan hệ").selectOption("IS_A");
      await expect.poll(async()=> (await canvasEdges(page)).every(e=>e[2]==="IS_A")).toBe(true);
      await page.getByLabel("Lọc quan hệ").selectOption("");
    }
  }
  writeFileSync(output+"/view-verified.json",JSON.stringify(results,null,2));
});
