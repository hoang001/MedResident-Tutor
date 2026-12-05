import httpx
import pytest

from app.ai.model_service import ModelServiceClient, ModelServiceError
from app.core.config import Settings
from app.modules.practice.providers import MockProvider, get_provider
from tests.test_practice_contracts import PAYLOAD


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
@pytest.mark.parametrize(
    "local_ready,local_post,expected",
    [(200, 200, "local"), (503, None, "runpod"), (200, 429, "runpod"),
     (200, 404, "runpod"), (200, 504, None), (200, 422, None),
     (200, "connect", "runpod"), (200, "read", None)],
)
async def test_auto_medical_selection(monkeypatch, local_ready, local_post, expected):
    medical, _ = await MockProvider().evaluate("medical", PAYLOAD)
    calls = []

    def handler(request):
        is_local = request.url.host == "local.invalid"
        calls.append((is_local, request.method))
        assert request.headers["X-API-Key"] == ("local-test-key" if is_local else "remote-test-key")
        if request.method == "GET":
            return httpx.Response(local_ready if is_local else 200, json={"status": "ready"})
        status = local_post if is_local else 200
        if status == "connect":
            raise httpx.ConnectError("fixture", request=request)
        if status == "read":
            raise httpx.ReadError("fixture", request=request)
        return httpx.Response(status, json={"medical_evaluation": medical})

    original = ModelServiceClient.__init__

    def bind_transport(self, settings):
        original(self, settings, transport=httpx.MockTransport(handler))

    monkeypatch.setattr(ModelServiceClient, "__init__", bind_transport)
    provider = get_provider(Settings(
        _env_file=None, practice_provider="auto", model_calls_enabled=True,
        medical_local_base_url="http://local.invalid", medical_local_api_key="local-test-key",
        model_service_base_url="https://remote.invalid", model_service_api_key="remote-test-key",
    ))
    if expected:
        value, meta = await provider.evaluate("medical", PAYLOAD)
        assert value == medical and meta["provider"] == expected and provider.mode == "http"
    else:
        with pytest.raises(ModelServiceError) as error:
            await provider.evaluate("medical", PAYLOAD)
        if local_post == "read":
            assert error.value.may_have_started
        else:
            assert error.value.upstream_status == local_post
    assert sum(method == "POST" and not local for local, method in calls) == (expected == "runpod")
    assert sum(method == "POST" and local for local, method in calls) == (local_ready == 200)
