/*
 * Harm done by the place itself, told to the player.
 *
 * Some dungeons hurt everything in them every few turns (d_info's E: line:
 * the Illusory Castle's illusions, Mount Doom's heat, the Nether Realm, the
 * Void's darkness, the Helcaraxe's cold, Cirith Ungol's foul air, the acid of
 * the drowned places), and some terrain hurts whoever stands on it (f_info's
 * E: line: lava, fire, ice, nether mist). tome2 does both through project()
 * from the dungeon (`who` -100) with PROJECT_HIDE, so nothing is drawn, and
 * project_p describes a hit only to a blind hero (a sighted one is expected
 * to have seen the bolt): the hero's health fell with nothing said. The wrap
 * of project() says what hurt them when the hero, not blind, loses health to
 * it, in tome2's message log (so the HUD, history and sounds have it).
 *
 * tome2 tells the dungeon's effect from the terrain's only by PROJECT_ITEM
 * (the dungeon's also strikes items). Its loop over the level meant to skip
 * grids that are neither the hero's nor hold an object, but tests the wrong
 * variable and strikes every grid on the hero's row; the wrap skips those.
 *
 * Copyright (c) 1997 Ben Harrison, and others
 *
 * This software may be copied and distributed for educational, research,
 * and not for profit purposes provided that this copyright and statement
 * are included in all such copies.
 */

#include "cave.hpp"
#include "cave_type.hpp"
#include "defines.hpp"
#include "dungeon_flag.hpp"
#include "feature_type.hpp"
#include "game.hpp"
#include "player_type.hpp"
#include "util.hpp"
#include "variable.hpp"
#include "z-term.hpp"

#include <string>

namespace {

/* What hurts, by the kind of harm: as the place's (the dungeon) and as the terrain's verb. */
struct Harm
{
	int typ;
	char const *place;
	char const *verb;
};

constexpr Harm HARMS[] = {
	{ GF_FIRE, "The heat of this place burns you.", "burns" },
	{ GF_HELL_FIRE, "The hellfire of this place burns you.", "burns" },
	{ GF_COLD, "The bitter cold of this place freezes you.", "freezes" },
	{ GF_ICE, "The ice of this place freezes you.", "freezes" },
	{ GF_ACID, "The waters of this place burn you.", "burns" },
	{ GF_POIS, "The foul air of this place sickens you.", "sickens" },
	{ GF_NETHER, "The nether of this place drains your life.", "drains" },
	{ GF_DARK, "The darkness of this place tears at you.", "chills" },
	{ GF_CONFUSION, "The illusions of this place assail your mind.", "confuses" },
};

std::string harm_message(int typ, bool place)
{
	char const *said = "Something in this place hurts you.";
	char const *verb = "hurts";
	for (auto const &h : HARMS)
	{
		if (h.typ != typ) continue;
		said = h.place;
		verb = h.verb;
	}
	if (place) return said;
	std::string name = game->edit_data.f_info[cave[p_ptr->py][p_ptr->px].feat].name;
	if (name.rfind("a ", 0) == 0) name.erase(0, 2);
	return "The " + name + " " + verb + " you.";
}

}

extern "C" {

bool __real__Z7projectiiiiiii(int who, int rad, int y, int x, int dam, int typ, int flg);

bool __wrap__Z7projectiiiiiii(int who, int rad, int y, int x, int dam, int typ, int flg)
{
	if (who != -100) return __real__Z7projectiiiiiii(who, rad, y, x, dam, typ, flg);
	bool const place = flg & PROJECT_ITEM;
	bool const here = (y == p_ptr->py) && (x == p_ptr->px);
	if (place && !here && !(game->dungeon_flags & DF_DAMAGE_FEAT) && cave[y][x].o_idxs.empty()) return false;
	bool const blind = p_ptr->blind;
	s32b const before = p_ptr->chp;
	bool const done = __real__Z7projectiiiiiii(who, rad, y, x, dam, typ, flg);
	if (here && !blind && alive && !death && p_ptr->chp < before)
	{
		cmsg_print(TERM_L_RED, harm_message(typ, place));
	}
	return done;
}

}
