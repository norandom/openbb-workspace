"""Development bootstrap must not copy saved API credentials to the browser."""

from types import SimpleNamespace

from routers.development import filter_credentials


def test_filter_credentials():
    extras = {"openaiApiKey": "example", "perplexityApiKey": "example", "theme": "dark"}
    source = SimpleNamespace(endpointHeaders=[], url=SimpleNamespace(username=None, password=None, query=None))
    user = SimpleNamespace(
        pro_display_settings=SimpleNamespace(model_extra=extras),
        api_sources=[source, SimpleNamespace(endpointHeaders=["private"])],
    )
    filter_credentials(user)
    assert extras == {"theme": "dark"}
    assert user.api_sources == [source]
