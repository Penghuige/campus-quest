"""Public mentor directory and teacher certification transport DTOs."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

MentorState = Literal["OPEN_FOR_MENTORING", "LIMITED", "NOT_ACCEPTING"]
MentorWorkMode = Literal["ONLINE", "OFFLINE", "EITHER"]

SearchText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
ShortText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)
]
MediumText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
TitleText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)
]
DirectionText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
TagText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)
]


class MentorFields(BaseModel):
    """Every field a teacher may fill in; contact data is deliberately absent."""

    model_config = ConfigDict(extra="forbid")
    name: ShortText
    faculty: MediumText
    title: TitleText
    research_direction: DirectionText
    introduction: LongText
    guidance_topics: LongText
    mentoring_notes: LongText
    achievements: LongText
    office_hours: MediumText
    weekly_hours: Annotated[int, Field(ge=0, le=40)]
    work_mode: MentorWorkMode
    guidance_state: MentorState
    tags: Annotated[list[TagText], Field(max_length=10)]
    has_public_materials: bool


class MentorProfileSave(MentorFields):
    model_config = ConfigDict(extra="forbid")
    version: Annotated[int, Field(strict=True, ge=0)]


class MentorApplicationState(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["NOT_APPLIED", "PENDING", "APPROVED", "REJECTED"]
    application_id: UUID | None
    version: int
    profile_version: int | None
    requested_at: datetime | None
    reviewed_at: datetime | None
    review_comment: str | None


class MentorProfileState(BaseModel):
    model_config = ConfigDict(extra="forbid")
    profile: MentorFields | None
    version: int
    updated_at: datetime | None
    application: MentorApplicationState


class MentorApplicationSubmit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    profile_version: Annotated[int, Field(strict=True, ge=1)]


class MentorDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Annotated[int, Field(strict=True, ge=1)]


class MentorRejection(MentorDecision):
    comment: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
    ]


class MentorApplicationQueueItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_id: UUID
    application_id: UUID
    name: str
    faculty: str
    title: str
    version: int
    profile_version: int
    requested_at: datetime


class MentorApplicationQueue(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[MentorApplicationQueueItem]
    total: int


class MentorApplicationDetail(MentorApplicationState):
    user_id: UUID
    application_id: UUID
    profile: MentorFields


class MentorSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    name: str
    faculty: str
    title: str
    research_direction: str
    guidance_state: MentorState
    work_mode: MentorWorkMode
    weekly_hours: int
    tags: list[str]


class MentorDetail(MentorSummary):
    introduction: str
    guidance_topics: str
    mentoring_notes: str
    achievements: str
    office_hours: str
    has_public_materials: bool


class MentorListResponse(BaseModel):
    items: list[MentorSummary]
    total: int
    limit: int
    offset: int


class MentorQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    q: SearchText | None = None
    faculty: SearchText | None = None
    title: SearchText | None = None
    guidance_state: list[MentorState] = Field(default_factory=list)
    work_mode: list[MentorWorkMode] = Field(default_factory=list)
    min_weekly_hours: Annotated[int, Field(ge=0, le=40)] = 0
    tag: list[SearchText] = Field(default_factory=list, max_length=10)
    limit: Annotated[int, Field(ge=1, le=50)] = 50
    offset: Annotated[int, Field(ge=0)] = 0
