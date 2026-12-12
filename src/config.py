from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    llm_api_base: str = ""
    llm_api_key: str = "local"
    llm_model: str = "inkling-2-mini"
    llm_timeout: float = Field(default=90, gt=0, le=300)


@lru_cache
def get_settings() -> Settings:
    return Settings()
