"""Add the PostgreSQL self-study course catalogue from the November 2026 crosswalk."""

import sqlalchemy as sa

from alembic import op

revision = "20261120_0008"
down_revision = "20261110_0007"
branch_labels = None
depends_on = None

# Frozen crosswalk of curriculum_tree.json and curriculum_map.json for this revision.
COURSES = [
    ("SĐH001", "Triết học", 1, None, "curriculum_tree.json"),
    (
        "SĐH002",
        "Phương pháp NCKH, chuyển đổi số và ứng dụng trí tuệ nhân tạo",
        2,
        None,
        "curriculum_tree.json",
    ),
    ("SĐH006", "Thống kê và phân tích số liệu nghiên cứu", 2, None, "curriculum_tree.json"),
    ("SĐH009", "Phương sư phạm lâm sàng", 2, None, "curriculum_tree.json"),
    ("SĐH010", "Dịch tễ học lâm sàng", 2, None, "curriculum_tree.json"),
    (
        "CS032",
        "Tính chuyên nghiệp + Học từ thực tế và phát triển bản thân trong trong thực hành y khoa.",
        1,
        None,
        "curriculum_tree.json",
    ),
    (
        "CS033",
        "Thực hành dựa trên hệ thống + Kỹ năng giao tiếp và phối hợp trong thực hành y khoa.",
        1,
        None,
        "curriculum_tree.json",
    ),
    ("CS034", "Kỹ năng lâm sàng Ngoại khoa cơ bản", 1, None, "curriculum_tree.json"),
    ("HT015", "Gây mê hồi sức Ngoại khoa", 1, None, "curriculum_tree.json"),
    ("B21CN1", "Cấp cứu ngoại Chấn thương chỉnh hình", 1, 4, "curriculum_map.json"),
    ("B21CN2", "Cấp cứu ngoại Thần kinh - Cột sống", 1, None, "curriculum_tree.json"),
    ("B21CN3", "Cấp cứu ngoại Tiêu hóa - Gan mật tụy", 1, None, "curriculum_tree.json"),
    ("B21CN4", "Cấp cứu ngoại Thận tiết niệu - Nam học", 1, None, "curriculum_tree.json"),
    ("B21CN5", "Cấp cứu ngoại Tim mạch - Lồng ngực", 1, None, "curriculum_tree.json"),
    ("B21CN6", "Cấp cứu ngoại Nhi", 1, None, "curriculum_tree.json"),
    ("B21CN7", "Chấn thương chỉnh hình chi trên", 2, 6, "curriculum_map.json"),
    ("B21CN8", "Chấn thương chỉnh hình chi dưới", 2, 6, "curriculum_map.json"),
    ("B21CN9", "Phẫu thuật khớp", 2, 6, "curriculum_map.json"),
    ("B21CN10", "Chấn thương cột sống", 2, 6, "curriculum_map.json"),
    ("B21CN11", "Phẫu thuật gãy xương, trật khớp chi trên", 3, 4, "curriculum_map.json"),
    (
        "B21CN12",
        "Phẫu thuật gãy xương, trật khớp chi dưới - khung chậu",
        3,
        4,
        "curriculum_map.json",
    ),
    ("B21CN13", "Phẫu thuật thay khớp và nội soi khớp", 3, 4, "curriculum_map.json"),
    ("B21CN14", "Phẫu thuật kết hợp xương ít xâm lấn", 3, 4, "curriculum_map.json"),
    ("B21CN15", "Phẫu thuật chấn thương cột sống", 3, 4, "curriculum_map.json"),
    ("B21CN16", "Bệnh lý thoái hóa cột sống cổ", 3, 4, "curriculum_map.json"),
    ("B21CN17", "Bệnh lý thoái hóa cột sống thắt lưng", 3, 4, "curriculum_map.json"),
    ("B21CN18", "Phẫu thuật cột sống ít xâm lấn", 3, 4, "curriculum_map.json"),
]


def upgrade():
    table = op.create_table(
        "practice_courses",
        sa.Column("code", sa.String(32), primary_key=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("training_year", sa.Integer),
        sa.Column("credits", sa.Integer),
        sa.Column("source", sa.String(64), nullable=False),
        sa.Column("position", sa.Integer, nullable=False),
    )
    op.bulk_insert(
        table,
        [
            dict(
                code=code,
                name=name,
                training_year=year,
                credits=credits,
                source=source,
                position=index,
            )
            for index, (code, name, year, credits, source) in enumerate(COURSES)
        ],
    )


def downgrade():
    op.drop_table("practice_courses")
