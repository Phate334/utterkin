from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    llm_api_base: str = ""
    llm_api_key: str = "local"
    llm_model: str = "inkling-2-mini"
    llm_reasoning_effort: Literal[
        "none", "minimal", "low", "medium", "high", "xhigh", "max"
    ] = "none"


@lru_cache
def get_settings() -> Settings:
    return Settings()
