"""Build source-scoped classifications without changing questions or publication."""
import json,re,unicodedata
from collections import Counter
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/"data"
OUT=DATA/"curriculum/course-scope-audit"
ACTIVE=("B21CN1","B21CN7","B21CN8","B21CN10")
A,U,L,S=ACTIVE
J="B21CN9"
BOOK06="SRC_ORTHO_EMERGENCY_001"
BOOK21="SRC_ORTHO_TEXTBOOK_001"
PATTERNS={
 S:r"cot song|dot song|cung sau c[12]|doi.cham|tuy song|tuy co|that lung|atlanto|than kinh tuy|manh cung",
 U:r"chi tren|xuong quay|xuong tru|xuong don|xuong canh tay|canh tay|canh.cang tay|cang tay|ban tay|co tay|ngon tay|khop vai|khop khuyu|mom khuyu|gan gap ngon|mo ngon|ngon cai|bao gan gap|xuong ba vai",
 L:r"chi duoi|xuong dui|cang chan|khung chau|xuong chau|mam chay|banh che|co chan|ban chan|khop goi|khop hang|xuong mac|xuong chay|xep chom dui|chom xuong dui",
}
URGENT=r"so cuu|xu tri ban dau|cap cuu ban dau|uu tien ban dau|kiem soat chay mau|sang loc ton thuong mach|hoi suc|chen ep khoang cap|cat loc vet thuong ho|gay ho.*(cat loc|phan loai)|vet thuong phan mem|hoai thu sinh hoi|uon van"
JOINT=r"thay khop|noi soi|tai tao day chang|phau thuat khop|chuyen gan|tai tao khop"
EXCLUDE=r"dai cuong u xuong|dai cuong di tat|u noi sun|u xuong|di tat bam sinh|chan thuong so nao"
AMBIGUOUS=r"^(dinh nghia|mo ta|trinh bay|neu|cac buoc|phan loai|dieu tri|bien chung)( la gi| nhu the nao)?[? .]*$"
BASE06={**dict.fromkeys([1,3,5,6,9,11],A),**dict.fromkeys([12,15,16,18,19],U),**dict.fromkeys([17,21,22,23,24,25],L),20:S}
BASE21={**dict.fromkeys([4,5,6,7,8,9],A),**dict.fromkeys(range(15,18),S),**dict.fromkeys(range(18,29),U),**dict.fromkeys(range(29,37),L)}

def rows(p):
 return [json.loads(s) for s in p.read_text(encoding="utf8").splitlines() if s.strip()]

def norm(s):
 return "".join(c for c in unicodedata.normalize("NFD",str(s or "").lower().replace("đ","d")) if not unicodedata.combining(c))

def main():
 before=json.loads((OUT/"before.json").read_text(encoding="utf8"))
 books=before["books"]
 workbook=DATA/"knowledge-extraction/qa200-20261123/confirmed-workbook-import"
 edits={r["id"]:r for name in ("study.jsonl","qa200.jsonl") for r in rows(workbook/name)}
 inv={r["id"]:r for r in rows(DATA/"knowledge-extraction/self-study-enrichment-v1/inventory.jsonl")}
 web={r["id"]:r for r in before["web"]}
 result=[]
 for key in sorted(inv.keys()|web.keys()):
  i,w,e=inv.get(key,{}),web.get(key,{}),edits.get(key,{})
  title=e.get("title") or e.get("question") or w.get("title") or i["title"]
  answer=e.get("reference_answer") or w.get("answer") or ""
  refs=[]
  for ch in i.get("chapters",[]):
   for c in books[ch["source_id"]]["chapters"]:
    if c["number"]==ch["number"]:
     refs.append(dict(source_id=ch["source_id"],chapter=c["number"],title=c["title"]))
  if not refs:
   for ev in w.get("evidence",[]):
    for c in books.get(ev["source_id"],{}).get("chapters",[]):
     ref=dict(source_id=ev["source_id"],chapter=c["number"],title=c["title"])
     if c["start"]<=ev["page_start"]<=c["end"] and ref not in refs: refs.append(ref)
  topic=w.get("topic") or (refs[0]["title"] if len(refs)==1 else None)
  q=norm(title)
  context=norm(" ".join([w.get("topic") or "",*w.get("criteria",[]),answer[:1500]]))
  chapter_codes={ (BASE06 if c["source_id"]==BOOK06 else BASE21).get(c["chapter"]) for c in refs }
  chapter_codes.discard(None)
  explicit=[k for k,p in PATTERNS.items() if re.search(p,q)]
  corroborates=[k for k,p in PATTERNS.items() if re.search(p,context)]
  review=[]; related=[]; primary=None
  if re.search(JOINT,q):review.append(J)
  if re.search(EXCLUDE,q) or (refs and all(re.search(EXCLUDE,norm(c["title"])) for c in refs)):
   status="outside"; reason="Mục tiêu về u, dị tật hoặc nhóm ngoài các luồng chấn thương đang mở."
  elif re.match(AMBIGUOUS,q) or len(q)<18:
   status="pending"; reason="Đề chưa nêu mục tiêu đủ rõ để xác nhận học phần."
  elif len(explicit)>1:
   status="pending"; review+=explicit; reason="Đề có nhiều vùng. Cần đối chiếu yêu cầu chính và các ý đáp án."
  elif explicit==[S]:
   primary=S; reason="Câu hỏi trực tiếp về tổn thương hoặc đánh giá cột sống."
  elif re.search(URGENT,q) and not (explicit and re.search(r"dieu tri phau thuat|dieu tri bien chung|chi dinh ket hop",q)):
   primary=A; related=explicit; reason="Yêu cầu xử trí ban đầu, tổn thương cấp cứu hoặc điều trị cấp cứu."
  elif explicit:
   primary=explicit[0]; reason="Vùng tổn thương nằm trong câu hỏi; mục tiêu cần đánh giá ở cấp câu."
   if A in chapter_codes and re.search(r"gay ho|v[eé]t thuong|hut mau|chen ep khoang",q):
    related=[A]
  elif len(chapter_codes)==1 and len(refs)==1 and not re.search(r"nhiem trung|khang sinh|phan loai chung|vai tro chung",q):
   primary=next(iter(chapter_codes)); reason="Đề giới hạn vào mục tiêu trong chương có phạm vi rõ; không thấy yêu cầu khác trong đề."
  elif len(set(w.get("codes",[])) & set(ACTIVE))==1:
   primary=next(iter(set(w["codes"]) & set(ACTIVE)));reason="Liên kết định danh gốc của pilot, có provenance nhập kho."
  else:
   status="pending"; review+=sorted(set(corroborates)|chapter_codes)
   reason="Chủ đề chung hoặc nhiều nguồn; cần rà mục tiêu chấm và đoạn nguồn trước khi gán."
  if primary:
   status="multiple" if related else "assigned"
  result.append(dict(id=key,title=title,topic=topic,primary=primary,related=sorted(set(related)-{primary}),
      proposed=sorted(set(review)),status=status,reason=reason,source_chapters=refs,
      review_level="editorial_rule_screen",version="course-scope-20261127",
      origins=[name for name,ok in (("study",key in inv),("web",key in web)) if ok]))
 path=DATA/"curriculum/course-question-decisions.jsonl"
 path.write_text("".join(json.dumps(r,ensure_ascii=False)+"\n" for r in result),encoding="utf8")
 counts={k:Counter() for k in ACTIVE+(J,)}
 for r in result:
  for k in [r["primary"],*r["related"],*r["proposed"]]:
   if k not in counts:continue
   if k in r["proposed"]:counts[k]["proposed"]+=1
   else:
    counts[k]["practice"]+=r["id"] in before["practice_ids"]
    counts[k]["draft"]+=r["id"] in web and not web[r["id"]]["published"]
    counts[k]["study"]+=r["id"] in before["study_ids"]
 summary=dict(total=len(result),origins=Counter(x for r in result for x in r["origins"]),
     statuses=Counter(r["status"] for r in result),courses=counts)
 (OUT/"classification-summary.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding="utf8")
 print(summary)
if __name__=="__main__":main()
