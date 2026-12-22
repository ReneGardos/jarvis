from app.services import property as P


def test_nominatim_address_is_normalised():
    r = P.parse_nominatim([{"lat": "56.136238", "lon": "9.159699", "display_name": "31, Danmarksgade, Marienlund, Ikast, Ikast-Brande Kommune, Region Midtjylland, 7430, Danmark",
                            "address": {"house_number": "31", "road": "Danmarksgade", "town": "Ikast", "postcode": "7430", "municipality": "Ikast-Brande Kommune"}}])
    assert r["adresse"] == "Danmarksgade 31, 7430 Ikast" and r["vej"] == "Danmarksgade" and r["husnr"] == "31" and r["praecis"] and r["kommune"] == "Ikast-Brande"
    r2 = P.parse_nominatim([{"lat": "56", "lon": "9", "display_name": "Ikast, Danmark", "address": {"town": "Ikast"}}])
    assert r2["adresse"] == "Ikast, Danmark" and not r2["praecis"]
