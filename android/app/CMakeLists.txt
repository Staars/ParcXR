cmake_minimum_required(VERSION 3.22.1)
project(QuestXHRAndroid LANGUAGES C CXX)

if(NOT ANDROID OR NOT ANDROID_ABI STREQUAL "arm64-v8a")
    message(FATAL_ERROR "QuestXHR requires the Android NDK and arm64-v8a")
endif()

if(QUESTXHR_GAME STREQUAL "fadenwache")
    set(app_name "Fadenwache")
    set(app_view "defense")
elseif(QUESTXHR_GAME STREQUAL "sharks")
    set(app_name "Sharks vs Aliens")
    set(app_view "sharks")
elseif(QUESTXHR_GAME STREQUAL "mariencross")
    set(app_name "Marien-Cross")
    set(app_view "race")
else()
    message(FATAL_ERROR "Set QUESTXHR_GAME to sharks, fadenwache or mariencross")
endif()

find_package(OpenXR CONFIG REQUIRED)
set(native "${CMAKE_CURRENT_SOURCE_DIR}/../../native")
set(glue "${ANDROID_NDK}/sources/android/native_app_glue")
add_subdirectory("${native}/game" "${CMAKE_CURRENT_BINARY_DIR}/game")

add_library(questxhr SHARED
    "${glue}/android_native_app_glue.c"
    "${native}/xr/actions.cpp"
    "${native}/xr/assets.cpp"
    "${native}/xr/device.cpp"
    "${native}/xr/hud.cpp"
    "${native}/xr/main.cpp"
    "${native}/xr/renderer.cpp"
)
target_compile_features(questxhr PRIVATE cxx_std_20)
target_compile_definitions(questxhr PRIVATE QUESTXHR_APP_NAME="${app_name}" QUESTXHR_APP_VIEW=${app_view})
set_target_properties(questxhr PROPERTIES CXX_EXTENSIONS OFF)
target_include_directories(questxhr PRIVATE "${glue}")
target_compile_options(questxhr PRIVATE
    "$<$<COMPILE_LANGUAGE:CXX>:-Wall;-Wextra;-Wpedantic;-Wno-missing-field-initializers>"
    "$<$<CONFIG:Debug>:-O2>" "$<$<CONFIG:Release>:-O3>")
target_link_libraries(questxhr PRIVATE questxhr_game OpenXR::openxr_loader android log vulkan)

if(QUESTXHR_GAME STREQUAL "sharks")
    target_compile_definitions(questxhr PRIVATE QUESTXHR_SHARKS)
    target_sources(questxhr PRIVATE "${native}/xr/sharks.cpp")
    target_link_libraries(questxhr PRIVATE jnigraphics aaudio)
endif()
