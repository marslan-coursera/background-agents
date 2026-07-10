"""Model routing helpers for sandbox-local OpenCode requests."""

from __future__ import annotations

import os
from collections.abc import Mapping

TRUTHY = {"1", "true", "yes", "on"}
FALSY = {"0", "false", "no", "off"}

ANTHROPIC_TO_BEDROCK_MODELS: dict[str, str] = {
    "claude-haiku-4-5": "anthropic.claude-haiku-4-5-20251001-v1:0",
    "claude-haiku-4-5-20251001": "anthropic.claude-haiku-4-5-20251001-v1:0",
    "claude-sonnet-4-5": "anthropic.claude-sonnet-4-5-20250929-v1:0",
    "claude-sonnet-4-5-20250929": "anthropic.claude-sonnet-4-5-20250929-v1:0",
    "claude-sonnet-4-6": "anthropic.claude-sonnet-4-6",
    "claude-opus-4-5": "anthropic.claude-opus-4-5-20251101-v1:0",
    "claude-opus-4-5-20251101": "anthropic.claude-opus-4-5-20251101-v1:0",
    "claude-opus-4-6": "anthropic.claude-opus-4-6-v1",
    "claude-opus-4-7": "anthropic.claude-opus-4-7",
    "claude-opus-4-8": "global.anthropic.claude-opus-4-8",
    "claude-fable-5": "anthropic.claude-fable-5",
}


def split_model_id(model: str) -> tuple[str, str]:
    """Split a model ID into provider and model parts."""
    if "/" in model:
        provider_id, model_id = model.split("/", 1)
        return provider_id, model_id
    return "anthropic", model


def prefer_bedrock_for_anthropic(environ: Mapping[str, str] | None = None) -> bool:
    """Return whether Anthropic model IDs should be routed through Bedrock."""
    env = environ or os.environ
    explicit = env.get("OPENINSPECT_PREFER_BEDROCK_FOR_ANTHROPIC")
    if explicit is not None:
        normalized = explicit.strip().lower()
        if normalized in FALSY:
            return False
        if normalized in TRUTHY:
            return True

    if env.get("AWS_BEARER_TOKEN_BEDROCK"):
        return True

    return bool(env.get("AWS_ACCESS_KEY_ID") and env.get("AWS_SECRET_ACCESS_KEY"))


def route_model_for_opencode(
    model: str | None,
    environ: Mapping[str, str] | None = None,
) -> tuple[str, str, str | None]:
    """Resolve provider/model IDs for OpenCode.

    Returns `(provider_id, model_id, routed_from)`, where `routed_from` is the
    original `provider/model` string when routing changed.
    """
    provider_id, model_id = split_model_id(model or "claude-sonnet-4-6")
    if (
        provider_id == "anthropic"
        and prefer_bedrock_for_anthropic(environ)
        and model_id in ANTHROPIC_TO_BEDROCK_MODELS
    ):
        return (
            "amazon-bedrock",
            ANTHROPIC_TO_BEDROCK_MODELS[model_id],
            f"{provider_id}/{model_id}",
        )

    return provider_id, model_id, None


def model_string_for_opencode(model: str | None, environ: Mapping[str, str] | None = None) -> str:
    """Return the OpenCode config model string after local routing."""
    provider_id, model_id, _ = route_model_for_opencode(model, environ)
    return f"{provider_id}/{model_id}"
