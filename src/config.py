from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    pi_rpc_command: str = ""
    llm_timeout: float = 60


@lru_cache
def get_settings() -> Settings:
    return Settings()
