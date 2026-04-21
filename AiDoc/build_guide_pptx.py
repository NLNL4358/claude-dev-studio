"""
사내공유 사용가이드 PPT 생성 스크립트.
실행: python build_guide_pptx.py
출력: claude-studio_사용가이드.pptx
"""

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR

# ── 색상 ──
BG = RGBColor(0x1A, 0x1F, 0x2E)            # 어두운 네이비
PANEL = RGBColor(0x24, 0x2B, 0x3D)
ACCENT = RGBColor(0x4A, 0x9E, 0xFF)         # 청록 강조
TEXT = RGBColor(0xE8, 0xEA, 0xED)
MUTED = RGBColor(0x9C, 0xA3, 0xAF)
DANGER = RGBColor(0xE7, 0x4C, 0x3C)
SUCCESS = RGBColor(0x2E, 0xCC, 0x71)
WARNING = RGBColor(0xF1, 0xC4, 0x0F)
PLACEHOLDER_BG = RGBColor(0x33, 0x3A, 0x4D)
PLACEHOLDER_BORDER = RGBColor(0x4A, 0x9E, 0xFF)

# ── 슬라이드 크기 (16:9) ──
SLIDE_W = Inches(13.333)
SLIDE_H = Inches(7.5)

prs = Presentation()
prs.slide_width = SLIDE_W
prs.slide_height = SLIDE_H

BLANK = prs.slide_layouts[6]  # blank


def add_bg(slide, color=BG):
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, SLIDE_W, SLIDE_H)
    bg.fill.solid()
    bg.fill.fore_color.rgb = color
    bg.line.fill.background()
    return bg


def add_text(slide, x, y, w, h, text, *, size=14, bold=False, color=TEXT,
             align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, font="맑은 고딕"):
    tb = slide.shapes.add_textbox(x, y, w, h)
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = Emu(0)
    tf.margin_right = Emu(0)
    tf.margin_top = Emu(0)
    tf.margin_bottom = Emu(0)
    tf.vertical_anchor = anchor
    lines = text.split("\n") if isinstance(text, str) else text
    for i, line in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        run = p.add_run()
        run.text = line
        run.font.name = font
        run.font.size = Pt(size)
        run.font.bold = bold
        run.font.color.rgb = color
    return tb


def add_bullets(slide, x, y, w, h, items, *, size=14, color=TEXT,
                accent_first=False, font="맑은 고딕"):
    tb = slide.shapes.add_textbox(x, y, w, h)
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = Emu(0)
    tf.margin_right = Emu(0)
    tf.margin_top = Emu(0)
    tf.margin_bottom = Emu(0)
    for i, item in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = PP_ALIGN.LEFT
        p.space_after = Pt(6)
        run = p.add_run()
        run.text = "• " + item
        run.font.name = font
        run.font.size = Pt(size)
        run.font.color.rgb = ACCENT if (accent_first and i == 0) else color
    return tb


def add_title_bar(slide, title, subtitle=None):
    # 좌측 색띠
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0.3),
                                  Inches(0.18), Inches(1.0))
    bar.fill.solid()
    bar.fill.fore_color.rgb = ACCENT
    bar.line.fill.background()
    add_text(slide, Inches(0.45), Inches(0.3), Inches(12.5), Inches(0.7),
             title, size=28, bold=True, color=TEXT)
    if subtitle:
        add_text(slide, Inches(0.45), Inches(1.0), Inches(12.5), Inches(0.4),
                 subtitle, size=14, color=MUTED)


def add_screenshot_box(slide, x, y, w, h, label, description):
    """이미지 placeholder (점선 박스 + 라벨 + 설명)."""
    box = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, x, y, w, h)
    box.fill.solid()
    box.fill.fore_color.rgb = PLACEHOLDER_BG
    box.line.color.rgb = PLACEHOLDER_BORDER
    box.line.width = Pt(2)
    box.line.dash_style = 7  # dash

    # 안 텍스트
    tb = slide.shapes.add_textbox(x, y, w, h)
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.margin_left = Inches(0.2)
    tf.margin_right = Inches(0.2)

    p1 = tf.paragraphs[0]
    p1.alignment = PP_ALIGN.CENTER
    r1 = p1.add_run()
    r1.text = "📷  " + label
    r1.font.name = "맑은 고딕"
    r1.font.size = Pt(16)
    r1.font.bold = True
    r1.font.color.rgb = ACCENT

    p2 = tf.add_paragraph()
    p2.alignment = PP_ALIGN.CENTER
    p2.space_before = Pt(8)
    r2 = p2.add_run()
    r2.text = description
    r2.font.name = "맑은 고딕"
    r2.font.size = Pt(11)
    r2.font.color.rgb = MUTED


def add_footer(slide, page_num, total):
    add_text(slide, Inches(0.4), Inches(7.05), Inches(8), Inches(0.3),
             "claude-studio 사용 가이드 (사내 공유용)", size=10, color=MUTED)
    add_text(slide, Inches(11.5), Inches(7.05), Inches(1.5), Inches(0.3),
             f"{page_num} / {total}", size=10, color=MUTED, align=PP_ALIGN.RIGHT)


def add_chip(slide, x, y, text, *, color=ACCENT, text_color=None):
    """라벨용 chip"""
    if text_color is None:
        text_color = RGBColor(0xFF, 0xFF, 0xFF)
    w = Inches(0.05 * len(text) + 0.4)
    if w > Inches(2.5):
        w = Inches(2.5)
    h = Inches(0.32)
    chip = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, w, h)
    chip.fill.solid()
    chip.fill.fore_color.rgb = color
    chip.line.fill.background()
    chip.adjustments[0] = 0.5
    tf = chip.text_frame
    tf.margin_left = Emu(0)
    tf.margin_right = Emu(0)
    tf.margin_top = Emu(0)
    tf.margin_bottom = Emu(0)
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    r = p.add_run()
    r.text = text
    r.font.name = "맑은 고딕"
    r.font.size = Pt(10)
    r.font.bold = True
    r.font.color.rgb = text_color
    return w


# ── 슬라이드 생성 함수들 ──

TOTAL = 20


def slide_cover():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    # 큰 표지
    add_text(s, Inches(0.8), Inches(2.5), Inches(11.5), Inches(1.4),
             "claude-studio", size=72, bold=True, color=ACCENT)
    add_text(s, Inches(0.8), Inches(3.6), Inches(11.5), Inches(0.7),
             "Claude Code가 한 일을 사람이 즉시 검증·롤백하는 데스크톱 워크스페이스",
             size=20, color=TEXT)
    add_text(s, Inches(0.8), Inches(4.4), Inches(11.5), Inches(0.5),
             "사내 개발자용 통합 개발·검증 콘솔  ·  v0.2 Beta",
             size=14, color=MUTED)

    add_screenshot_box(s, Inches(7.5), Inches(5.0), Inches(5.0), Inches(1.7),
                       "SCREENSHOT 1 — 앱 전체 실행 화면",
                       "3컬럼 전체가 보이는 상태 (프로젝트 선택 + 채팅 몇 개)")
    add_footer(s, 1, TOTAL)


def slide_what():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "이 앱이 뭐 하는 건데?", "한 줄 요약")

    add_bullets(s, Inches(0.5), Inches(1.6), Inches(7.5), Inches(2.5), [
        "Cursor·VSCode가 아니라 옆에 띄워 놓는 검증·운영 콘솔",
        "Claude Code CLI를 앱 안에서 세션으로 구동",
        "Claude가 본 앱의 DB 뷰어·웹뷰어·코드 변경 뷰어를 능동 제어",
        "DB SQL 위험도 자동 분류 + 사용자 확인 다이얼로그",
        "Git 기반 코드 변경 추적 + 파일별 롤백",
    ], size=15)

    # 차별점 박스
    add_text(s, Inches(0.5), Inches(4.2), Inches(7.5), Inches(0.4),
             "핵심 차별점", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(4.65), Inches(7.5), Inches(2.0), [
        "Cursor (AI IDE) → 본 앱은 코드 작성이 아니라 검증",
        "Claudia (Claude Code GUI) → 본 앱은 DB·코드 안전장치 통합",
        "SQL 클라이언트 → 본 앱은 Claude 연동 + 쿼리 자동 차단",
    ], size=13, color=MUTED)

    add_screenshot_box(s, Inches(8.3), Inches(1.6), Inches(4.7), Inches(5.3),
                       "SCREENSHOT 2",
                       "Claude가 DB 쿼리 실행해서\n DB 뷰어에 자동 반영된 화면")
    add_footer(s, 2, TOTAL)


def slide_layout():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "실행·첫 화면", "앱을 실행하면 이렇게 생겼습니다")

    # 3컬럼 다이어그램
    box_y = Inches(1.7)
    box_h = Inches(3.5)
    titles = [("왼쪽", "프로젝트 목록 + 전역 설정"),
              ("중앙", "작업 탭 (정보 / DB뷰어 / 웹뷰어 / MCP / 변경사항)"),
              ("오른쪽", "Claude 채팅")]
    widths = [Inches(2.8), Inches(5.0), Inches(2.8)]
    x = Inches(0.5)
    for (label, desc), w in zip(titles, widths):
        col = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, box_y, w, box_h)
        col.fill.solid()
        col.fill.fore_color.rgb = PANEL
        col.line.color.rgb = ACCENT
        col.line.width = Pt(1)
        col.adjustments[0] = 0.04
        add_text(s, x + Inches(0.2), box_y + Inches(0.3), w - Inches(0.4), Inches(0.5),
                 label, size=18, bold=True, color=ACCENT)
        add_text(s, x + Inches(0.2), box_y + Inches(0.9), w - Inches(0.4), Inches(2.4),
                 desc, size=13, color=TEXT)
        x += w + Inches(0.2)

    add_screenshot_box(s, Inches(0.5), Inches(5.4), Inches(12.3), Inches(1.5),
                       "SCREENSHOT 3 — 첫 실행 화면 (빈 상태)",
                       "프로젝트가 없는 상태 (왼쪽에 '프로젝트가 없습니다. + 버튼으로 추가하세요.')")
    add_footer(s, 3, TOTAL)


def slide_create_project():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "Step 1. 새 프로젝트 생성", "왼쪽 패널에서 프로젝트부터 추가")

    add_bullets(s, Inches(0.5), Inches(1.7), Inches(6.0), Inches(3.0), [
        "왼쪽 상단 [+ 새 프로젝트] 버튼 클릭",
        "프로젝트 이름 입력 (예: 대전청년포털, 내부 ERP 시스템)",
        "[생성] 클릭 → 즉시 활성화",
    ], size=15)

    add_screenshot_box(s, Inches(7.0), Inches(1.7), Inches(5.8), Inches(5.0),
                       "SCREENSHOT 4 — 새 프로젝트 모달",
                       "이름 입력 필드가 비어 있는 모달 상태")
    add_footer(s, 4, TOTAL)


def slide_project_info():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "Step 2. \"정보\" 탭 — 기본 설정",
                  "코드 경로 / 웹 URL / DB 연결 — 한 곳에서 관리")

    add_text(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(0.4),
             "채워야 할 3가지", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(2.15), Inches(6.5), Inches(2.5), [
        "프론트엔드 코드 경로 (예: D:\\projects\\my-app\\frontend)",
        "백엔드 코드 경로",
        "기본 웹 URL (예: http://localhost:3000)",
    ], size=14)

    add_text(s, Inches(0.5), Inches(4.5), Inches(6.5), Inches(0.4),
             "주의", size=14, bold=True, color=WARNING)
    add_bullets(s, Inches(0.5), Inches(4.95), Inches(6.5), Inches(2.0), [
        "코드 경로는 git 초기화된 폴더여야 변경사항 탭이 동작",
        "프론트·백엔드 둘 다 지정하면 Claude가 양쪽 모두 읽음",
    ], size=12, color=MUTED)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 5 — 정보 탭",
                       "이름·코드 경로 3개·웹 URL 모두 입력된 상태")
    add_footer(s, 5, TOTAL)


def slide_db_connection():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "Step 3. DB 연결 등록 (선택)",
                  "DB와 대화하려면 여기서 추가")

    add_bullets(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(3.0), [
        "정보 탭 하단 [+ 연결 추가] 클릭",
        "필수: 알리아스 / DB 타입 / 호스트:포트 / 유저 / 비번 / DB명",
        "환경: dev / stage / prod (prod는 안전장치 자동 강화)",
        "접근 모드: 읽기 전용(RO) / 읽기+쓰기(RW)",
        "[연결 테스트] → 성공 시 [저장]",
    ], size=14)

    add_text(s, Inches(0.5), Inches(5.0), Inches(6.5), Inches(0.4),
             "🔒 비밀번호는 OS 키체인(Windows 자격 증명 관리자)에 별도 저장",
             size=12, bold=True, color=SUCCESS)
    add_text(s, Inches(0.5), Inches(5.4), Inches(6.5), Inches(1.0),
             "SQLite에는 평문 비번 저장 안 됨",
             size=11, color=MUTED)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 6 — DB 연결 추가 모달",
                       "필드 채워진 후 [연결 테스트] 녹색 성공 상태")
    add_footer(s, 6, TOTAL)


def slide_session_start():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "Step 4. Claude 채팅 시작",
                  "두 가지 방법 — 자동 시작 권장")

    add_text(s, Inches(0.5), Inches(1.7), Inches(6.0), Inches(0.4),
             "시작 방법", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(2.15), Inches(6.5), Inches(1.5), [
        "자동 시작 (권장): 오른쪽 채팅 입력창을 클릭만 하면 시작",
        "수동 시작: 채팅 패널 우상단 ▶ 버튼 클릭",
    ], size=14)

    add_text(s, Inches(0.5), Inches(3.8), Inches(6.5), Inches(0.4),
             "세션 시작 시 자동 주입되는 것", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(4.25), Inches(6.5), Inches(2.5), [
        "활성 프로젝트의 이름·설명·코드 경로·웹 URL",
        "등록된 DB 연결 + 환경(dev/prod)·읽기 모드",
        "Claude가 본 앱 GUI를 능동 제어할 MCP 도구들",
    ], size=13, color=MUTED)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 7 — 세션 시작 중",
                       "채팅 입력창 클릭 직후 'Claude 세션 시작 중...' 인디케이터")
    add_footer(s, 7, TOTAL)


def slide_chat_basic():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "채팅 기본 사용법", "메시지 + 토큰 + 영속")

    add_bullets(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(3.0), [
        "Enter로 전송 (Shift+Enter는 줄바꿈)",
        "응답 스트리밍 중 'Claude 응답 중...' 인디케이터",
        "인디케이터 우측에 토큰 사용량 실시간 표시",
        "      마지막 in/out + 누적 in/out (1.23K, 4.56M 단위)",
        "메시지는 SQLite 자동 저장 → 앱 재시작해도 복원",
    ], size=14)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 8 — 채팅 + 토큰 표시",
                       "인디케이터에 '마지막 in/out: 1.23K/2.98K · 누적: 12.3K/56.7K'")
    add_footer(s, 8, TOTAL)


def slide_db_viewer():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "DB 뷰어 — 탐색 + 쿼리", "직접 SQL 실행도 가능")

    add_bullets(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(3.5), [
        "상단 셀렉트에서 DB 연결 전환",
        "좌측: 테이블 목록 + 검색창 (부분 일치)",
        "우측: SQL 에디터 + [실행] 버튼",
        "서브 탭: 탐색 / 히스토리",
        "      히스토리: 최근 50개 쿼리 (성공/실패, 실행 시간)",
    ], size=14)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 9 — DB 뷰어 사용 중",
                       "테이블 검색 'scho' + SQL 에디터 + 결과 행")
    add_footer(s, 9, TOTAL)


def slide_claude_db():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "채팅에서 DB 질의하면 자동 반영",
                  "Claude가 친 쿼리를 사용자가 눈으로 확인 → 검증 가능")

    add_text(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(0.4),
             "예시 시나리오", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(2.15), Inches(6.5), Inches(3.5), [
        "사용자: \"장학금 신청자 중 대전 사는 사람 몇 명이야?\"",
        "Claude가 db.execute_query 호출",
        "본 앱이 DB 뷰어 탭 자동 전환",
        "SQL 에디터에 쿼리 표시 + 결과 테이블 렌더",
        "사용자는 같은 쿼리를 수정·재실행 가능",
    ], size=13)

    add_chip(s, Inches(0.5), Inches(5.6), "★ 핵심 UX — Claude의 쿼리를 사람이 검토",
             color=SUCCESS, text_color=RGBColor(0xFF, 0xFF, 0xFF))

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 10 — Claude 쿼리 자동 반영",
                       "채팅 응답 + DB 뷰어 SQL/결과가 동시에 보이는 전체 화면")
    add_footer(s, 10, TOTAL)


def slide_safety():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "안전장치 — DELETE·DROP 자동 차단",
                  "위험도 자동 분류 + 사용자 확인 다이얼로그")

    add_text(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(0.4),
             "위험도 분류", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(2.15), Inches(6.5), Inches(3.5), [
        "CRITICAL: DROP, TRUNCATE — 무조건 확인",
        "HIGH: DELETE, UPDATE WHERE 없음 — 무조건 확인",
        "MEDIUM: ALTER, INSERT 등 — prod에서만 확인",
        "prod 추가 강화: DB 이름 정확히 재입력해야 승인",
    ], size=13)

    add_text(s, Inches(0.5), Inches(5.5), Inches(6.5), Inches(0.4),
             "동작", size=14, bold=True, color=DANGER)
    add_text(s, Inches(0.5), Inches(5.95), Inches(6.5), Inches(1.0),
             "사용자가 직접 실행해도, Claude가 실행해도 같은 다이얼로그.\n"
             "거부 시 Claude에게 [안전장치] 사용자가 거부 반환.",
             size=12, color=MUTED)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 11 — 위험 쿼리 모달",
                       "'Claude의 MCP 도구가 요청' + HIGH 뱃지 + DELETE SQL + 거부/승인 버튼")
    add_footer(s, 11, TOTAL)


def slide_web_basic():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "웹뷰어 — 내장 브라우저",
                  "프로젝트의 웹 URL을 앱 안에서 바로 확인")

    add_bullets(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(2.0), [
        "기본 웹 URL 자동 로드, 주소창에 직접 URL 입력 가능",
        "뒤로/앞으로/새로고침/외부 브라우저로 열기",
    ], size=14)

    add_text(s, Inches(0.5), Inches(3.7), Inches(6.5), Inches(0.4),
             "📐 폼팩터 선택 (모바일 테스트)", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(4.15), Inches(6.5), Inches(1.5), [
        "📱 360 / 📱 414 / 📲 768 / 💻 1280 / 🖥 1920",
        "직접 입력도 가능 (360~1920)",
    ], size=12, color=MUTED)

    add_text(s, Inches(0.5), Inches(5.7), Inches(6.5), Inches(0.4),
             "🔍 Fit / 1:1 토글", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(6.15), Inches(6.5), Inches(0.8), [
        "Fit: 패널 폭에 자동 축소  ·  1:1: 실제 크기 + 가로 스크롤",
    ], size=11, color=MUTED)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 12 — 모바일 폼팩터",
                       "designWidth=360 으로 페이지가 모바일 레이아웃으로 좁게")
    add_footer(s, 12, TOTAL)


def slide_claude_web():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "Claude도 웹뷰어를 능동 제어",
                  "두 가지 도구 — 빠른 본앱 제어 vs 인스펙트")

    add_text(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(0.4),
             "예시 질문", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(2.15), Inches(6.5), Inches(2.5), [
        "\"모바일에선 헤더 어떻게 보여?\" → web_set_viewport_width(360)",
        "\"콘솔 에러 확인해줘\" → Playwright MCP 헤드리스 Chromium",
    ], size=13)

    add_text(s, Inches(0.5), Inches(4.6), Inches(6.5), Inches(0.4),
             "두 도구 비교", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(5.05), Inches(6.5), Inches(2.0), [
        "본 앱 web 도구 → 즉시 (사용자 화면에 반영)",
        "Playwright MCP → 30초~1분 (헤드리스 Chromium 띄움)",
    ], size=12, color=MUTED)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 13 — Claude 웹뷰어 제어",
                       "채팅 \"모바일에선 어떻게 보여?\" + 웹뷰어 자동 360 전환")
    add_footer(s, 13, TOTAL)


def slide_changes():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "변경사항 탭 — git diff + 롤백",
                  "Claude가 친 코드 변경을 사람이 검토")

    add_bullets(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(3.0), [
        "변경사항 탭: git diff 기반 파일 트리",
        "파일 클릭 → 우측 Monaco DiffEditor에서 before/after 비교",
        "개별 [되돌리기] / 전체 [모두 되돌리기]",
        "운영 브랜치는 폴더명 재입력 강제",
        "[외부 에디터에서 열기] (VSCode/Cursor 연동)",
    ], size=13)

    add_text(s, Inches(0.5), Inches(5.4), Inches(6.5), Inches(0.4),
             "비교 기준 전환", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(5.85), Inches(6.5), Inches(1.2), [
        "working tree (HEAD vs 현재) / 최근 N개 커밋 / 특정 SHA",
    ], size=11, color=MUTED)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 14 — 변경사항 탭",
                       "왼쪽 파일 트리 + 오른쪽 DiffEditor 좌/우 비교")
    add_footer(s, 14, TOTAL)


def slide_mcp():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "MCP 대시보드", "Claude CLI 상태 + 진단")

    add_bullets(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(3.0), [
        "Claude Code CLI 카드: 설치 여부 / 버전 / 인증 상태 / 경로",
        "[재확인] / [인증 확인] / [공식 가이드] 버튼",
        "프로젝트 진단: 코드 경로 · DB 연결 · 웹 URL 존재 여부",
        "설치 안 됨 → [자동 설치] 버튼 (npm install -g)",
    ], size=14)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 15 — MCP 대시보드",
                       "Claude CLI 녹색 '인증됨' + 프로젝트 진단 모두 녹색 체크")
    add_footer(s, 15, TOTAL)


def slide_settings():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "전역 설정 — Claude API 키",
                  "외부 사용자: API 키로 Claude 사용")

    add_bullets(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(3.0), [
        "왼쪽 하단 [⚙ 전역 설정] 클릭",
        "Anthropic API 키 입력 (sk-ant-...)",
        "[저장] → OS 키체인에 저장 → 다음 세션부터 자동 주입",
        "[인증 확인]으로 ping 테스트",
        "[저장된 키 삭제]로 OAuth(claude login) 모드로 전환",
    ], size=13)

    add_text(s, Inches(0.5), Inches(5.4), Inches(6.5), Inches(0.4),
             "두 가지 인증 방식", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(5.85), Inches(6.5), Inches(1.2), [
        "OAuth (구독) — Claude Max/Pro 구독자, claude login 선행",
        "API 키 — 팀 공유·CI 환경",
    ], size=11, color=MUTED)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 16 — 전역 설정 모달",
                       "API 키 입력 + [저장]/[인증 확인] + 녹색 '인증 확인됨' 피드백")
    add_footer(s, 16, TOTAL)


def slide_scenarios():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "실전 시나리오 3개", "자주 쓰는 사용 패턴")

    cards = [
        ("① 사용자 데이터 확인",
         "\"장학금 신청자 중 강진수 씨 신청 내역 보여줘\"\n→ Claude가 DB 쿼리 실행 → DB 뷰어 자동 반영"),
        ("② 모바일 화면 확인",
         "\"메인 페이지가 모바일에서 어떻게 보여?\"\n→ web_set_viewport_width(360) → 본 앱 웹뷰어 자동 모바일"),
        ("③ 코드 변경 후 롤백",
         "\"로그인 로직 개선해줘\"\n→ Claude 코드 수정 → 변경사항에서 diff 확인 → [되돌리기]"),
    ]
    x = Inches(0.5)
    y = Inches(1.7)
    w = Inches(4.05)
    h = Inches(3.5)
    for title, body in cards:
        card = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, w, h)
        card.fill.solid()
        card.fill.fore_color.rgb = PANEL
        card.line.color.rgb = ACCENT
        card.line.width = Pt(1)
        card.adjustments[0] = 0.05
        add_text(s, x + Inches(0.25), y + Inches(0.3), w - Inches(0.5), Inches(0.5),
                 title, size=15, bold=True, color=ACCENT)
        add_text(s, x + Inches(0.25), y + Inches(0.95), w - Inches(0.5), Inches(2.4),
                 body, size=12, color=TEXT)
        x += w + Inches(0.15)

    add_screenshot_box(s, Inches(0.5), Inches(5.4), Inches(12.3), Inches(1.5),
                       "SCREENSHOT 17 — 시나리오 ② 화면",
                       "채팅 질문 + 웹뷰어 자동 모바일 전환된 전체 화면")
    add_footer(s, 17, TOTAL)


def slide_tips():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "탭 전환 + 프로젝트 관리 팁",
                  "자주 쓰는 단축 동작")

    add_bullets(s, Inches(0.5), Inches(1.7), Inches(6.5), Inches(3.5), [
        "탭 전환 시 상태 보존 (웹뷰어/DB/SQL 에디터 모두 유지)",
        "프로젝트 전환 시 채팅 메시지는 자동 복원 (DB 영속)",
        "다른 탭 state는 초기화 (의도적 — 명확한 컨텍스트 분리)",
        "앱 껐다 켜도 이전 대화 그대로 복원",
    ], size=14)

    add_text(s, Inches(0.5), Inches(5.4), Inches(6.5), Inches(0.4),
             "💡 팁", size=14, bold=True, color=WARNING)
    add_bullets(s, Inches(0.5), Inches(5.85), Inches(6.5), Inches(1.2), [
        "여러 프로젝트 병행 시 왼쪽 패널 클릭만으로 전환",
        "각 프로젝트의 Claude 세션은 독립 유지",
    ], size=11, color=MUTED)

    add_screenshot_box(s, Inches(7.3), Inches(1.7), Inches(5.5), Inches(5.0),
                       "SCREENSHOT 18 — 다중 프로젝트",
                       "왼쪽 프로젝트 목록에 여러 개 + 하나 활성")
    add_footer(s, 18, TOTAL)


def slide_troubleshoot():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "트러블슈팅", "자주 나는 문제와 해결")

    issues = [
        ("채팅 세션 시작 안 됨",
         "코드 경로 미설정 / Claude CLI 미설치 / 미인증\n→ 정보 탭 + MCP 대시보드 + 전역 설정 확인"),
        ("DB 연결 실패",
         "방화벽 · VPN · GSSAPI 인증\n→ mysql_native_password 계정으로 테스트"),
        ("Claude 응답 느림",
         "Playwright MCP 첫 호출 30초~1분 (Chromium 다운로드)\n→ 한 번 후엔 캐시. 단순 질문은 Playwright 안 거침"),
        ("웹뷰어가 비어 보임",
         "기본 웹 URL 미설정 or about:blank\n→ 주소창에 직접 URL 입력 or 정보 탭에서 설정"),
    ]
    y = Inches(1.7)
    for title, body in issues:
        card = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE,
                                   Inches(0.5), y, Inches(7.5), Inches(1.15))
        card.fill.solid()
        card.fill.fore_color.rgb = PANEL
        card.line.color.rgb = WARNING
        card.line.width = Pt(1)
        card.adjustments[0] = 0.1
        add_text(s, Inches(0.7), y + Inches(0.1), Inches(7.0), Inches(0.4),
                 "⚠ " + title, size=13, bold=True, color=WARNING)
        add_text(s, Inches(0.7), y + Inches(0.5), Inches(7.0), Inches(0.6),
                 body, size=11, color=MUTED)
        y += Inches(1.3)

    add_screenshot_box(s, Inches(8.3), Inches(1.7), Inches(4.7), Inches(5.0),
                       "SCREENSHOT 19 — Claude CLI 인증 필요 화면",
                       "MCP 대시보드의 노란 경고 + [자동 설치]/[가이드] 버튼")
    add_footer(s, 19, TOTAL)


def slide_outro():
    s = prs.slides.add_slide(BLANK)
    add_bg(s)
    add_title_bar(s, "마무리 · 추가 자료",
                  "데이터 위치 · 문의처")

    add_text(s, Inches(0.5), Inches(1.7), Inches(8.0), Inches(0.4),
             "데이터 저장 위치", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(2.15), Inches(8.0), Inches(2.5), [
        "%APPDATA%\\claude-studio\\data.db (Windows)",
        "프로젝트 · 연결 · 메시지 · 쿼리 히스토리 모두 여기",
        "비밀번호: OS 키체인 (Windows 자격 증명 관리자)",
    ], size=13)

    add_text(s, Inches(0.5), Inches(4.7), Inches(8.0), Inches(0.4),
             "문의 / 자료", size=14, bold=True, color=ACCENT)
    add_bullets(s, Inches(0.5), Inches(5.15), Inches(8.0), Inches(2.0), [
        "기획/요구사항: 강진수",
        "GitHub: (사내 레포 주소)",
        "Claude CLI 공식: docs.anthropic.com/en/docs/claude-code",
    ], size=12, color=MUTED)

    add_screenshot_box(s, Inches(8.8), Inches(1.7), Inches(4.0), Inches(5.0),
                       "SCREENSHOT 20",
                       "표지 화면 재사용 가능")
    add_footer(s, 20, TOTAL)


# ── 빌드 ──
slide_cover()
slide_what()
slide_layout()
slide_create_project()
slide_project_info()
slide_db_connection()
slide_session_start()
slide_chat_basic()
slide_db_viewer()
slide_claude_db()
slide_safety()
slide_web_basic()
slide_claude_web()
slide_changes()
slide_mcp()
slide_settings()
slide_scenarios()
slide_tips()
slide_troubleshoot()
slide_outro()

import os
out = os.path.join(os.path.dirname(__file__), "claude-studio_사용가이드.pptx")
prs.save(out)
print(f"저장 완료: {out}")
print(f"슬라이드 수: {len(prs.slides)}")
