from sandbox_runtime.model_routing import (
    model_string_for_opencode,
    prefer_bedrock_for_anthropic,
    route_model_for_opencode,
)


def test_routes_anthropic_model_to_bedrock_with_local_bedrock_token():
    provider, model, routed_from = route_model_for_opencode(
        "anthropic/claude-haiku-4-5",
        {"AWS_BEARER_TOKEN_BEDROCK": "token"},
    )

    assert provider == "amazon-bedrock"
    assert model == "anthropic.claude-haiku-4-5-20251001-v1:0"
    assert routed_from == "anthropic/claude-haiku-4-5"


def test_routes_anthropic_model_to_bedrock_with_standard_aws_credentials():
    provider, model, routed_from = route_model_for_opencode(
        "anthropic/claude-haiku-4-5",
        {
            "AWS_ACCESS_KEY_ID": "access-key",
            "AWS_SECRET_ACCESS_KEY": "secret-key",
            "AWS_SESSION_TOKEN": "session-token",
        },
    )

    assert provider == "amazon-bedrock"
    assert model == "anthropic.claude-haiku-4-5-20251001-v1:0"
    assert routed_from == "anthropic/claude-haiku-4-5"


def test_routes_bare_claude_model_to_bedrock_with_local_bedrock_token():
    assert model_string_for_opencode(
        "claude-sonnet-4-6",
        {"AWS_BEARER_TOKEN_BEDROCK": "token"},
    ) == "amazon-bedrock/anthropic.claude-sonnet-4-6"


def test_keeps_explicit_bedrock_model():
    provider, model, routed_from = route_model_for_opencode(
        "amazon-bedrock/anthropic.claude-sonnet-4-6",
        {"AWS_BEARER_TOKEN_BEDROCK": "token"},
    )

    assert provider == "amazon-bedrock"
    assert model == "anthropic.claude-sonnet-4-6"
    assert routed_from is None


def test_keeps_anthropic_model_when_bedrock_routing_disabled():
    provider, model, routed_from = route_model_for_opencode(
        "anthropic/claude-haiku-4-5",
        {
            "AWS_BEARER_TOKEN_BEDROCK": "token",
            "OPENINSPECT_PREFER_BEDROCK_FOR_ANTHROPIC": "false",
        },
    )

    assert provider == "anthropic"
    assert model == "claude-haiku-4-5"
    assert routed_from is None


def test_explicit_opt_in_without_bedrock_token():
    assert prefer_bedrock_for_anthropic(
        {"OPENINSPECT_PREFER_BEDROCK_FOR_ANTHROPIC": "true"}
    )
