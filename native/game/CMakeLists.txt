set(games "${CMAKE_CURRENT_SOURCE_DIR}/../../games")
add_library(questxhr_game STATIC
    "${games}/mariencross/quest/course.cpp"
    "${games}/mariencross/quest/mariencross.cpp"
    "${games}/mariencross/quest/ride.cpp"
    "${games}/fadenwache/shared/spider_defense.cpp"
    "${games}/fadenwache/quest/fadenwache.cpp"
    "${games}/fadenwache/quest/fadenwache_models.cpp")
target_compile_features(questxhr_game PUBLIC cxx_std_20)
set_target_properties(questxhr_game PROPERTIES CXX_EXTENSIONS OFF POSITION_INDEPENDENT_CODE ON)
target_include_directories(questxhr_game PUBLIC
    "${CMAKE_CURRENT_SOURCE_DIR}"
    "${games}/sharks-vs-aliens/shared"
    "${games}/sharks-vs-aliens/quest"
    "${games}/mariencross/quest"
    "${games}/fadenwache/shared"
    "${games}/fadenwache/quest")
target_compile_options(questxhr_game PRIVATE -Wall -Wextra -Wpedantic "$<$<CONFIG:Debug>:-O2>")

if(NOT ANDROID OR QUESTXHR_GAME STREQUAL "sharks")
    target_sources(questxhr_game PRIVATE
        "${games}/sharks-vs-aliens/shared/actors.cpp"
        "${games}/sharks-vs-aliens/shared/shell.cpp"
        "${games}/sharks-vs-aliens/shared/pilot.cpp"
        "${games}/sharks-vs-aliens/shared/lantern_shelf.cpp"
        "${games}/sharks-vs-aliens/quest/models.cpp"
        "${games}/sharks-vs-aliens/quest/sandbox.cpp"
        "${games}/sharks-vs-aliens/quest/draw.cpp")
endif()
