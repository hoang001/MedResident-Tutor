"""Serve the locked Medical checkpoint on the local Docker network."""

import os

import uvicorn

from local_model_testing.artifacts import check
from local_model_testing.worker import check_capacity
from medical_service.app import create_app
from medical_service.config import Settings


def main():
    check_capacity("medical")
    base, adapter, identity = check("medical")
    settings = Settings(
        base_path=base, adapter_path=adapter,
        adapter_sha256=identity["adapter_sha256"],
        adapter_config_sha256=identity["adapter_config_sha256"],
        base_config_sha256=identity["base_config_sha256"],
        api_key=os.environ["MEDICAL_LOCAL_API_KEY"],
    )
    uvicorn.run(create_app(settings), host="0.0.0.0", port=8101)


if __name__ == "__main__":
    main()
