"""Local settings tests. No Docker, provider calls or user credentials."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import stat
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import office


class SettingsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / ".env.office"
        target = patch.object(office, "config", self.path)
        target.start()
        self.addCleanup(target.stop)
        self.fields = {
            "BOX_LOGIN_EMAIL": "user@example.test",
            "BOX_OTP_FROM": office.SENDER,
            "BOX_RESEND_KEY": "re_test_only",
            "BOX_KEY_ID": "rzp_test_Example123",
            "BOX_KEY_SECRET": "test_secret_example",
        }

    def write(self, legacy=False):
        content = "".join(f"{k}={repr(v) if legacy else v}\n" for k, v in self.fields.items())
        self.path.write_text(content)

    def test_first_open_and_reopen_on_mac(self):
        with patch.object(office.sys, "platform", "darwin"), patch.object(office.subprocess, "run") as run:
            with redirect_stdout(StringIO()):
                office.edit()
                run.assert_called_once_with(["open", "-a", "TextEdit", str(self.path)], check=True)
                self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
                self.assertIn("BOX_OTP_FROM=onboarding@resend.dev", self.path.read_text())
                with self.assertRaisesRegex(SystemExit, "BOX_KEY_ID"):
                    office.validate()
                self.write()
                self.path.chmod(0o644)
                office.validate()
                self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
                saved = self.path.read_bytes()
                office.edit()
                office.validate()
                self.assertEqual(saved, self.path.read_bytes())
                self.assertEqual(saved.count(b"LOGIN_OTP_SECRET="), 1)
                self.assertEqual(saved.count(b"BOX_WEBHOOK_SECRET="), 1)

    def test_optional_whatsapp(self):
        self.write(legacy=True)
        office.validate()
        saved = self.path.read_bytes()
        with redirect_stdout(StringIO()):
            office.add_whatsapp_fields()
            office.add_whatsapp_fields()
        self.assertTrue(self.path.read_bytes().startswith(saved))
        self.assertEqual(self.path.read_text().count("WA_TOKEN="), 1)
        office.validate()
        self.fields["WA_TOKEN"] = "private_token_" * 3
        self.write()
        with self.assertRaisesRegex(SystemExit, "WA_PHONE_ID") as error:
            office.validate()
        self.assertNotIn(self.fields["WA_TOKEN"], str(error.exception))
        self.fields.update(WA_PHONE_ID="12345000001", WA_TO="15550100009",
                           WA_TEMPLATE="triploom_test_ticket", WA_LANGUAGE="en_US")
        self.write()
        office.validate()
        self.fields["WA_TO"] = "+1 555"
        self.write()
        with self.assertRaisesRegex(SystemExit, "WA_TO"):
            office.validate()

    def test_connections_private_and_optional(self):
        self.write(legacy=True)
        office.validate()
        saved = self.path.read_bytes()
        with redirect_stdout(StringIO()):
            office.add_connections()
            office.add_connections()
        self.assertTrue(self.path.read_bytes().startswith(saved))
        self.assertEqual(self.path.read_text().count("TMDB_TOKEN="), 1)
        office.validate()
        self.fields.update(LANGFUSE_PUBLIC_KEY="pk-lf-fixture", BOX_EXTRA_INBOXES="other@example.test")
        self.write()
        with self.assertRaisesRegex(SystemExit, "Langfuse") as error:
            office.validate()
        self.assertNotIn("fixture", str(error.exception))
        self.fields.update(LANGFUSE_SECRET_KEY="sk-lf-fixture", LANGFUSE_REGION="us")
        self.write()
        office.validate()
        self.fields.update(BOX_EXTRA_INBOXES="not an inbox")
        self.write()
        with self.assertRaisesRegex(SystemExit, "BOX_EXTRA_INBOXES"):
            office.validate()

    def test_preserve_legacy_credentials(self):
        self.fields.update({k: "a" * 63 + str(i) for i,k in enumerate(office.INTERNAL)})
        self.write(legacy=True)
        saved = self.path.read_bytes()
        office.validate()
        self.assertEqual(saved, self.path.read_bytes())

    def test_invalid_ids_rejected_without_echo(self):
        for bad in ["rzp_live_SecretData", "wrong_key_confidential", "", "rzp_test_"]:
            self.fields["BOX_KEY_ID"] = bad
            self.write()
            with self.assertRaisesRegex(SystemExit, "BOX_KEY_ID") as err:
                office.validate()
            if bad:
                self.assertNotIn(bad, str(err.exception).replace("rzp_test_", ""))
            self.assertNotIn(self.fields["BOX_KEY_SECRET"], str(err.exception))
            self.assertNotIn("LOGIN_OTP_SECRET", self.path.read_text())

    def test_reject_unexpected_or_duplicate_line_privately(self):
        for line in ["BOX_KEY_ID=confidential", "confidential", "OTHER=confidential"]:
            self.write()
            with self.path.open("a") as f:
                f.write(line)
            with self.assertRaisesRegex(SystemExit, "line 6") as err:
                office.validate()
            self.assertNotIn("confidential", str(err.exception))

    def test_never_edit_link(self):
        target = self.path.with_name("original")
        target.write_text("original")
        self.path.symlink_to(target)
        with self.assertRaisesRegex(SystemExit, "without links"):
            office.init_file()
        self.assertEqual(target.read_text(), "original")


if __name__ == "__main__":
    unittest.main()
