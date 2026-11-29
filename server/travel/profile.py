from django.core.exceptions import RequestDataTooBig
from django.http import HttpResponse

from .api import Invalid, endpoint, fields
from .media import clean_image
from .models import ProfilePhoto
from .security import allowance

MAX_UPLOAD = 2 * 1024 * 1024
NO_STORE = {"Cache-Control": "private, no-store"}


@endpoint("GET", private=True)
def photo(request, data):
    content = ProfilePhoto.objects.filter(user=request.actor).values_list("content", flat=True).first()
    if content is None:
        return HttpResponse(status=204, headers=NO_STORE)
    return HttpResponse(
        bytes(content),
        content_type="image/jpeg",
        headers={**NO_STORE, "Content-Disposition": 'inline; filename="profile-photo.jpg"'},
    )


@endpoint("POST", private=True, upload=True)
def update_photo(request, data):
    if not allowance("profile-photo", str(request.actor.pk), 8, 600):
        raise Invalid("Upload limit reached. Try again later.", 429)
    if request.content_type != "multipart/form-data":
        raise Invalid("Choose a profile photo.", 415)
    try:
        files = request.FILES.getlist("photo")
        if len(files) != 1 or set(request.FILES) != {"photo"} or request.POST:
            raise Invalid("Choose one profile photo.")
    except RequestDataTooBig:
        raise Invalid("Choose a file under 2 MB.", 413) from None
    source = files[0]
    if source.size > MAX_UPLOAD:
        raise Invalid("Choose a file under 2 MB.", 413)
    content = clean_image(source, max_edge=384)
    ProfilePhoto.objects.update_or_create(user=request.actor, defaults={"content": content})
    return {}


@endpoint("POST", private=True)
def remove_photo(request, data):
    fields(data, [])
    ProfilePhoto.objects.filter(user=request.actor).delete()
    return {}
