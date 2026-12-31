import contextlib
import io
import sqlite3
import unittest

from tests import support  # noqa: I001  (app보다 먼저)

from alembic import command

OLD_HEAD = "b7d3e9a41c06"


class MigrationTest(unittest.TestCase):
    def setUp(self):
        self.path = support.TMP_DIR / f"mig-{self._testMethodName}.db"
        self.path.unlink(missing_ok=True)

    def upgrade(self, revision="head") -> str:
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            support.upgrade(self.path, revision)
        return out.getvalue()

    def sql(self, query: str, args=()) -> list[tuple]:
        with contextlib.closing(sqlite3.connect(self.path)) as conn, conn:
            return conn.execute(query, args).fetchall()

    def seed(self):
        self.upgrade(OLD_HEAD)
        now = "2026-01-01 00:00:00"
        self.sql(
            "INSERT INTO trip (id, name, currency, created_at, updated_at) VALUES (1,'t','KRW',?,?)",
            (now, now),
        )
        self.sql("INSERT INTO day (id, trip_id, date, sort_order) VALUES (1,1,'2026-10-03',0)")
        rows = [  # id, amount, currency, paid_by
            (1, 1000, None, "participant_1"),  # 빈 통화
            (2, 2000, "krw", "participant_2"),  # 소문자
            (3, 3200, "JPY", "participant_1"),  # 다른 통화
            (4, 12.5, "THB", "participant_1"),  # 모르는 통화
            (5, 100.5, "KRW", "participant_1"),  # 소수 원
            (6, -5, "KRW", "participant_1"),  # 음수
            (7, float("inf"), "KRW", "participant_1"),  # 무한대
            (8, 0, "KRW", "participant_1"),  # 0
            (9, None, "KRW", "participant_1"),  # 금액 없음
            (10, 500, "KRW", None),  # 낸 사람 없음
            (11, 700, "KRW", "someone"),  # 모르는 사람
        ]
        for item_id, amount, currency, paid_by in rows:
            self.sql(
                "INSERT INTO itinerary_item (id, day_id, position, title, source, cost_amount,"
                " cost_currency, paid_by, is_must_visit, created_at, updated_at)"
                " VALUES (?,1,?,?,'manual',?,?,?,0,?,?)",
                (item_id, item_id, f"item{item_id}", amount, currency, paid_by, now, now),
            )

    def test_moves_odd_costs(self):
        self.seed()
        self.sql("DELETE FROM app_settings")
        self.sql(
            "INSERT INTO app_settings (id, participant_1_name, participant_2_name,"
            " route_sort_enabled, ai_translate_enabled, updated_at)"
            " VALUES (1,'바꾼1','바꾼2',1,0,'2026-01-01')"
        )
        before = self.sql("SELECT id, cost_amount, cost_currency, paid_by FROM itinerary_item")
        out = self.upgrade()
        self.assertIn("[v2] expenses moved=8 skipped=2", out)

        rows = self.sql(
            "SELECT e.legacy_item_id, e.amount_minor, e.currency, e.fx_source, e.base_amount_minor,"
            " p.member_key FROM expense e LEFT JOIN person p ON p.id = e.payer_id ORDER BY 1"
        )
        self.assertEqual(
            rows,
            [
                (1, 1000, "KRW", "same", 1000, "participant_1"),
                (2, 2000, "KRW", "same", 2000, "participant_2"),
                (3, 3200, "JPY", "none", None, "participant_1"),
                (4, 1250, "THB", "none", None, "participant_1"),
                (5, 101, "KRW", "same", 101, "participant_1"),
                (8, 0, "KRW", "same", 0, "participant_1"),
                (10, 500, "KRW", "same", 500, None),
                (11, 700, "KRW", "same", 700, None),
            ],
        )
        self.assertEqual(self.sql("SELECT decimals, is_builtin FROM currency WHERE code='THB'"), [(2, 0)])
        self.assertEqual(self.sql("SELECT COUNT(*) FROM expense_share"), [(16,)])
        self.assertEqual(self.sql("SELECT COUNT(*) FROM trip_participant"), [(2,)])
        self.assertEqual(self.sql("SELECT name FROM person ORDER BY id"), [("바꾼1",), ("바꾼2",)])
        # 원본 컬럼은 그대로다.
        self.assertEqual(
            self.sql("SELECT id, cost_amount, cost_currency, paid_by FROM itinerary_item"), before
        )

    def test_view_code_only_adds_a_table(self):
        self.seed()
        self.upgrade("e9a3c5d7b042")
        dump = "SELECT name, sql FROM sqlite_master WHERE name NOT LIKE '%trip_view_code%' ORDER BY name"
        schema, trips = self.sql(dump), self.sql("SELECT * FROM trip")
        self.upgrade("c3a7e1f50d28")
        self.assertEqual((self.sql(dump), self.sql("SELECT * FROM trip")), (schema, trips))
        self.assertEqual(self.sql("SELECT COUNT(*) FROM trip_view_code"), [(0,)])

    def test_old_view_codes_keep_showing_expenses(self):
        self.seed()
        self.upgrade("a4d8e6b13c75")
        insert = "INSERT INTO trip_view_code (trip_id, code, key, created_at) VALUES (?, ?, 'k', '2026-01-01')"
        self.sql(insert, (1, "aaaa2222"))
        self.upgrade()
        self.sql(insert, (2, "bbbb3333"))  # 옛 서버가 새 스키마에 적을 때
        self.assertEqual(self.sql("SELECT trip_id, show_expenses FROM trip_view_code ORDER BY 1"), [(1, 1), (2, 1)])
        self.assertEqual(self.sql("SELECT trip_id, allow_edit FROM trip_view_code ORDER BY 1"), [(1, 0), (2, 0)])

    def test_route_columns_do_not_disturb_the_old_server(self):
        self.seed()
        self.upgrade("c3a7e1f50d28")
        columns = [name for _, name, *_ in self.sql("PRAGMA table_info(itinerary_item)")]
        select = f"SELECT {', '.join(columns)} FROM itinerary_item ORDER BY id"
        before = self.sql(select)
        self.upgrade()
        self.assertEqual(self.sql(select), before)
        # 옛 서버는 새 칸을 모르는 채로 적는다.
        self.sql(
            "INSERT INTO itinerary_item (id, day_id, position, title, source, is_must_visit, created_at, updated_at)"
            " VALUES (99,1,99,'new','manual',0,'2026-01-01','2026-01-01')"
        )
        self.assertEqual(
            self.sql("SELECT DISTINCT leg_from_id, leg_mode, leg_memo FROM itinerary_item"), [(None, None, None)]
        )
        self.assertEqual(self.sql("SELECT COUNT(*) FROM route_memo"), [(0,)])

    def test_leg_upgrade_preserves_existing_expenses_and_shares(self):
        self.seed()
        self.upgrade("f5b9d2a86c31")
        expenses = self.sql("SELECT * FROM expense ORDER BY id")
        shares = self.sql("SELECT * FROM expense_share ORDER BY expense_id, person_id")
        self.upgrade()
        self.assertEqual(self.sql("SELECT * FROM expense_leg"), [])
        self.assertEqual(self.sql("SELECT * FROM expense ORDER BY id"), expenses)
        self.assertEqual(self.sql("SELECT * FROM expense_share ORDER BY expense_id, person_id"), shares)

    def test_without_settings_row(self):
        self.seed()
        self.sql("DELETE FROM app_settings")
        self.upgrade()
        self.assertEqual(self.sql("SELECT name FROM person ORDER BY id"), [("희경",), ("재승",)])

    def test_empty_database_and_models_match(self):
        out = self.upgrade()
        self.assertIn("[v2] expenses moved=0 skipped=0", out)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM expense"), [(0,)])
        with support.database(self.path), contextlib.redirect_stdout(io.StringIO()):
            command.check(support.alembic_config())  # 다르면 예외

    def test_downgrade_and_upgrade_again(self):
        self.seed()
        self.upgrade()
        with support.database(self.path), contextlib.redirect_stdout(io.StringIO()):
            command.downgrade(support.alembic_config(), OLD_HEAD)
        self.assertIn("moved=8 skipped=2", self.upgrade())


if __name__ == "__main__":
    unittest.main()
