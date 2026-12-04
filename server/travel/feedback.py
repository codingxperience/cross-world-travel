from .api import Invalid, endpoint, fields, slow_error, text
from .models import AppRating
from .security import allowance


def public(rating):
    return {"rating": rating.rating, "comment": rating.comment, "updated": rating.updated}


@endpoint("GET", private=True)
def current(request, data):
    rating = AppRating.objects.filter(user=request.actor).first()
    return {"rating": public(rating) if rating else None}


@endpoint("POST", private=True)
def save(request, data):
    fields(data, ["rating", "comment", "platform"])
    if not allowance("app-rating", str(request.actor.pk), 10, 3600):
        slow_error()
    score = data["rating"]
    if type(score) is not int or not 1 <= score <= 5:
        raise Invalid("Choose a rating from one to five stars.")
    comment = data["comment"]
    if comment != "":
        try:
            comment = text(comment, 0, 1000)
        except Invalid as error:
            raise Invalid("Keep your comment under 1,000 characters.") from error
    if data["platform"] not in AppRating.Platform.values:
        raise Invalid("Check the fields and try again.")
    rating, _ = AppRating.objects.update_or_create(
        user=request.actor,
        defaults={"rating": score, "comment": comment, "platform": data["platform"]},
    )
    return {"rating": public(rating)}
