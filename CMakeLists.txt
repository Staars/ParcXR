cmake_minimum_required(VERSION 3.22.1)
project(QuestXHR LANGUAGES CXX)

add_subdirectory(native/game)
include(CTest)
if(BUILD_TESTING)
    add_executable(questxhr_tests tests/mariencross.cpp)
    target_link_libraries(questxhr_tests PRIVATE questxhr_game)
    add_test(NAME mariencross COMMAND questxhr_tests
        "${CMAKE_CURRENT_SOURCE_DIR}/android/app/src/main/assets/mariencross.mcx")

    add_executable(questxhr_recenter_test tests/recenter.cpp)
    target_compile_features(questxhr_recenter_test PRIVATE cxx_std_20)
    target_include_directories(questxhr_recenter_test PRIVATE native/xr)
    add_test(NAME recenter COMMAND questxhr_recenter_test)
endif()
