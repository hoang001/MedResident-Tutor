"""Default deployment entrypoint. Teaching is available via explicit opt-in."""

import os

from .app import create_app
from .config import Settings, shared_api_key_variable


def feedback_mode():
    value = os.getenv("PRACTICE_FEEDBACK_MODE", "reference")
    if value not in {"reference", "teaching_model"}:
        raise ValueError("Invalid PRACTICE_FEEDBACK_MODE")
    return value


def create_deployment_app():
    if feedback_mode() == "teaching_model":
        from .unified import app

        return app
    return create_app(Settings.from_env(api_key_variable=shared_api_key_variable()))
