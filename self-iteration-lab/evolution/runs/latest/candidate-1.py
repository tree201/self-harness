import unicodedata
import re

def normalize(value):
    if value is None:
        return ""

    # Handle lists by joining their normalized elements
    if isinstance(value, list):
        value = " ".join(normalize(item) for item in value)
        # Fall through to final normalization pass
    else:
        value = str(value)

    # Unicode compatibility normalization
    value = unicodedata.normalize("NFKC", value)

    # Lowercase
    value = value.lower()

    # Collapse all whitespace to single spaces and trim
    value = re.sub(r"\s+", " ", value).strip()

    # Remove spaces before common punctuation (.,;:!? etc.)
    value = re.sub(r"\s+([.,;:!?])", r"\1", value)

    return value
