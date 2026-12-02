from typing import Literal

from pydantic import ConfigDict, Field, field_validator, model_validator

from app.schemas.common import CamelModel


class GuideFact(CamelModel):
    ref: str = Field(pattern=r"^F[0-9]{3}$")
    day: str | None = Field(default=None, max_length=20)
    place: str | None = Field(default=None, max_length=200)
    text: str | None = Field(default=None, max_length=3000)
    source_kind: Literal[
        "user_note",
        "recorded_location",
        "manual_location",
        "planned",
    ] = "user_note"


class GuideRequest(CamelModel):
    model_config = ConfigDict(
        alias_generator=CamelModel.model_config["alias_generator"],
        populate_by_name=True,
        extra="forbid",
    )

    request_id: str = Field(min_length=1, max_length=100)
    style: Literal["xiaohongshu", "practical", "recap", "custom"] = "xiaohongshu"
    language: str = Field(default="zh-CN", min_length=2, max_length=20)
    target_length: int = Field(default=800, ge=100, le=2000)
    custom_instruction: str | None = Field(default=None, max_length=1000)
    facts: list[GuideFact] = Field(min_length=1, max_length=200)
    warnings: list[str] = Field(default_factory=list, max_length=30)

    @field_validator("facts")
    @classmethod
    def unique_refs(cls, facts: list[GuideFact]) -> list[GuideFact]:
        refs = [fact.ref for fact in facts]
        if len(refs) != len(set(refs)):
            raise ValueError("fact refs must be unique")
        return facts

    @model_validator(mode="after")
    def bounded_input(self) -> "GuideRequest":
        characters = sum(
            len(fact.text or "") + len(fact.place or "") + len(fact.day or "")
            for fact in self.facts
        )
        if characters > 30_000:
            raise ValueError("guide input exceeds character limit")
        return self


class GuideParagraph(CamelModel):
    text: str = Field(min_length=1, max_length=3000)
    kind: Literal["recorded", "suggestion"] = "recorded"
    fact_refs: list[str] = Field(default_factory=list, max_length=20)


class GuideSection(CamelModel):
    heading: str = Field(min_length=1, max_length=120)
    paragraphs: list[GuideParagraph] = Field(min_length=1, max_length=20)


class GuideResult(CamelModel):
    title: str = Field(min_length=1, max_length=120)
    intro: str = Field(default="", max_length=2000)
    sections: list[GuideSection] = Field(default_factory=list, max_length=20)
    hashtags: list[str] = Field(default_factory=list, max_length=20)
    warnings: list[str] = Field(default_factory=list, max_length=30)
