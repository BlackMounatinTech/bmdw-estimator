from datetime import date
from typing import Literal, Optional
from pydantic import BaseModel, Field, ConfigDict, field_validator

class Model(BaseModel):
    model_config = ConfigDict(extra='ignore', allow_inf_nan=False)

class Food(Model):
    id: str = Field(max_length=100)
    name: str = Field(min_length=1,max_length=1000)
    kcal: float = Field(ge=0,le=15000)
    protein: float = Field(ge=0,le=1000)
    carbs: float = Field(ge=0,le=2000)
    fat: float = Field(ge=0,le=1500)
    fiber: float = Field(default=0,ge=0,le=300)
    source: str = Field(default='Manual estimate',max_length=1000)
    replaces: Optional[str] = Field(default=None,max_length=100)

class JournalEntry(Model):
    id: str = Field(max_length=100)
    text: str = Field(min_length=1,max_length=10000)
    time: str = Field(max_length=80)
    walkingMinutes: float = Field(ge=0,le=600)

class Ingredient(Model):
    key: str = Field(max_length=100)
    qty: float = Field(ge=0,le=30)

class MealPlan(Model):
    id: str = Field(max_length=100)
    time: str = Field(max_length=100)
    title: str = Field(max_length=200)
    ingredients: list[Ingredient] = Field(max_length=30)
    prep: str = Field(max_length=3000)
    kcal: float = Field(ge=0,le=15000)
    protein: float = Field(ge=0,le=1000)
    carbs: float = Field(ge=0,le=2000)
    fat: float = Field(ge=0,le=1500)
    fiber: float = Field(ge=0,le=300)

class ExercisePlan(Model):
    id: str = Field(max_length=100)
    name: str = Field(max_length=200)
    sets: int = Field(ge=0,le=10)
    reps: str = Field(max_length=100)
    rest: float = Field(ge=0,le=600)
    load: str = Field(max_length=200)
    cue: str = Field(max_length=1000)

class WorkoutPlan(Model):
    title: str = Field(max_length=200)
    tag: str = Field(max_length=100)
    duration: str = Field(max_length=100)
    cardio: float = Field(ge=0,le=600)
    note: str = Field(max_length=5000)
    exercises: list[ExercisePlan] = Field(max_length=10)

class PlanOverride(Model):
    note: str = Field(max_length=8000)
    meals: list[MealPlan] = Field(max_length=10)
    workout: WorkoutPlan

class TrainingItem(Model):
    name: str = Field(max_length=200)
    detail: str = Field(max_length=2000)

class CompletedTraining(Model):
    title: str = Field(max_length=200)
    items: list[TrainingItem] = Field(max_length=15)

class Day(Model):
    planOverride: Optional[PlanOverride] = None
    completedTraining: Optional[CompletedTraining] = None
    journal: list[JournalEntry] = Field(default_factory=list,max_length=100)
    updateDraft: str = Field(default="",max_length=10000)
    completedAt: dict[str,str] = Field(default_factory=dict,max_length=300)
    checks: dict[str,bool] = Field(default_factory=dict,max_length=300)
    logs: list[Food] = Field(default_factory=list,max_length=100)
    mealIntakes: dict[str,Food] = Field(default_factory=dict,max_length=20)
    loads: dict[str,str] = Field(default_factory=dict,max_length=100)
    notes: str = Field(default='',max_length=10000)
    water: int = Field(default=0,ge=0,le=30)
    pain: float = Field(default=0,ge=0,le=10)
    energy: float = Field(default=3,ge=1,le=5)
    kneeMode: bool = False
    weight: str = Field(default='',max_length=20)
    waist: str = Field(default='',max_length=20)
    walkMinutes: float = Field(default=0,ge=0,le=600)
    sleep: str = Field(default='',max_length=10)

    @field_validator('loads')
    @classmethod
    def load_sizes(cls,value):
        if any(len(k)>100 or len(v)>100 for k,v in value.items()): raise ValueError('Load entry too long')
        return value

class Settings(Model):
    start: str
    calories: int = Field(ge=2300,le=3500)
    maintenance: int = Field(ge=2400,le=5000)
    age: int = Field(ge=18,le=90)
    sex: Literal['unspecified','male','female']
    activity: float = Field(ge=1.2,le=1.9)
    weight: float = Field(ge=100,le=400)
    height: float = Field(ge=48,le=90)

    @field_validator('start')
    @classmethod
    def valid_start(cls,value):
        if date.fromisoformat(value).isoformat()!=value: raise ValueError('Invalid date')
        return value

class State(Model):
    settings: Settings
    days: dict[str,Day] = Field(max_length=400)
    shopping: dict[str,bool] = Field(max_length=100)

    @field_validator('days')
    @classmethod
    def valid_dates(cls,value):
        for key in value:
            if date.fromisoformat(key).isoformat()!=key: raise ValueError('Invalid date')
        return value

class Save(Model):
    revision: int = Field(ge=0,strict=True)
    state: State
